// 質問事項の Excel（事務所用・顧問先回答用）。罫線・折り返し・A4印刷設定のため exceljs を使う
import type { Workbook, Worksheet, Borders } from 'exceljs'
import { OFFICE } from '@/lib/coverLetter'

export type QExcelItem = { text: string; answered: boolean; answer: string }
export type QExcelInfo = {
  clientName: string; processMonth: string; questionDate: string; questioner: string; category: string
}

const FONT = 'ＭＳ Ｐゴシック'
const THIN = { style: 'thin' as const, color: { argb: 'FF808080' } }
const BOX: Partial<Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN }
const HEAD_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFE7E6E6' } }

async function newBook(): Promise<Workbook> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = OFFICE.name
  return wb
}

function setupPrint(ws: Worksheet, lastCol: string) {
  ws.pageSetup = {
    paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    horizontalCentered: true, printArea: `A1:${lastCol}${ws.rowCount}`,
  }
  ws.headerFooter = { oddFooter: '&C&P / &N' }
}

// 文字数から行の高さのめやす（折り返し分）
function rowHeight(texts: { s: string; width: number }[], min = 18) {
  let lines = 1
  for (const { s, width } of texts) {
    const perLine = Math.max(1, Math.floor(width * 0.95 / 2))   // 全角1文字 ≒ 幅2
    const n = String(s || '').split(/\r?\n/).reduce((a, l) => a + Math.max(1, Math.ceil([...l].length / perLine)), 0)
    lines = Math.max(lines, n)
  }
  return Math.max(min, lines * 15 + 6)
}

function cellStyle(ws: Worksheet, r: number, c: number, o: { bold?: boolean; size?: number; center?: boolean; fill?: boolean; border?: boolean; wrap?: boolean } = {}) {
  const cell = ws.getCell(r, c)
  cell.font = { name: FONT, size: o.size ?? 10.5, bold: o.bold }
  cell.alignment = { vertical: o.center ? 'middle' : 'top', horizontal: o.center ? 'center' : 'left', wrapText: o.wrap ?? true }
  if (o.fill) cell.fill = HEAD_FILL
  if (o.border) cell.border = BOX
  return cell
}

async function save(wb: Workbook, fileName: string) {
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = fileName
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|\r\n]/g, '').replace(/\s+/g, '').slice(0, 40)
const shortName = (s: string) => safe(s.replace(/株式会社|有限会社|合同会社|一般社団法人|㈱|㈲/g, '')) || safe(s)

// 事務所用：すべての質問と回答・確認の印
export async function downloadQuestionExcel(info: QExcelInfo, items: QExcelItem[]) {
  const wb = await newBook()
  const ws = wb.addWorksheet('質問事項')
  const W = [6, 7, 58, 40]
  ws.columns = W.map(width => ({ width }))
  ws.mergeCells('A1:D1')
  cellStyle(ws, 1, 1, { bold: true, size: 14, wrap: false }).value = `質問事項　${info.clientName}`
  ws.getRow(1).height = 24
  ws.mergeCells('A2:D2')
  cellStyle(ws, 2, 1, { wrap: false }).value =
    `処理月：${info.processMonth}　／　質問日：${info.questionDate}　／　質問者：${info.questioner}　／　区分：${info.category}`
  const H = 4
  ;['No.', '確認', '質問内容', '回答'].forEach((h, i) => { cellStyle(ws, H, i + 1, { bold: true, center: true, fill: true, border: true }).value = h })
  items.forEach((it, i) => {
    const r = H + 1 + i
    cellStyle(ws, r, 1, { center: true, border: true }).value = i + 1
    cellStyle(ws, r, 2, { center: true, border: true, size: 12 }).value = it.answered ? '☑' : '☐'
    cellStyle(ws, r, 3, { border: true }).value = it.text
    cellStyle(ws, r, 4, { border: true }).value = it.answer || ''
    ws.getRow(r).height = rowHeight([{ s: it.text, width: W[2] }, { s: it.answer, width: W[3] }])
  })
  ws.views = [{ state: 'frozen', ySplit: H }]
  setupPrint(ws, 'D')
  ws.pageSetup.printTitlesRow = `${H}:${H}`
  await save(wb, `質問事項_${shortName(info.clientName)}_${info.processMonth || info.questionDate}.xlsx`)
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const warekiToday = () => new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())

// 顧問先回答用を印刷用の画面で開く（印刷の画面で「PDFに保存」すれば PDF）。
// クリックの処理の中ですぐ呼ぶこと（後から開くとポップアップが止められる）
export function openAnswerSheetPrint(info: QExcelInfo, items: QExcelItem[], sender: string) {
  const list = items.filter(it => !it.answered)
  if (!list.length) { alert('未回答の質問がありません'); return false }
  const w = window.open('', '_blank')
  if (!w) { alert('印刷用の画面を開けませんでした。ブラウザのポップアップを許可してください'); return false }
  const br = (s: string) => esc(s).replace(/\r?\n/g, '<br>')
  const rows = list.map((it, i) => `<tr><td class="no">${i + 1}</td><td class="q">${br(it.text)}</td><td class="a"></td></tr>`).join('')
  const title = `ご確認のお願い_${shortName(info.clientName)}_${info.processMonth || info.questionDate}`
  w.document.write(`<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 15mm 15mm 15mm }
  * { box-sizing: border-box }
  body { margin: 0; background: #e5e7eb; font-family: "ＭＳ Ｐゴシック","MS PGothic","Yu Gothic","Meiryo",sans-serif; color: #000; font-size: 10.5pt }
  .sheet { width: 210mm; min-height: 297mm; margin: 10mm auto; padding: 15mm; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.2) }
  .date { text-align: right }
  .to { font-size: 13pt; font-weight: bold; margin-top: 2mm }
  .from { text-align: right; line-height: 1.5; margin-top: 2mm }
  .from .tel { font-size: 9pt }
  h1 { text-align: center; font-size: 16pt; margin: 8mm 0 6mm }
  p { margin: 0 0 3mm; line-height: 1.6 }
  table { width: 100%; border-collapse: collapse; margin-top: 4mm }
  thead { display: table-header-group }
  th, td { border: 1px solid #808080; padding: 2mm; vertical-align: top }
  th { background: #E7E6E6; font-weight: bold; text-align: center }
  tr { page-break-inside: avoid }
  td.no { width: 11mm; text-align: center; vertical-align: middle }
  td.q { width: 52%; line-height: 1.5; word-break: break-all }
  td.a { height: 26mm }
  .end { font-size: 9.5pt; margin-top: 4mm }
  .bar { position: sticky; top: 0; background: #1f2937; color: #fff; padding: 8px 16px; font: 14px sans-serif; display: flex; gap: 12px; align-items: center; z-index: 1 }
  .bar button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 6px 14px; font-size: 14px; cursor: pointer }
  @media print { body { background: #fff } .bar { display: none } .sheet { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none } }
</style></head><body>
<div class="bar"><button onclick="print()">印刷・PDFに保存</button><span>印刷の画面で「送信先」を「PDFに保存」にするとPDFになります。「ヘッダーとフッター」はオフにしてください。</span></div>
<div class="sheet">
  <div class="date">${esc(warekiToday())}</div>
  <div class="to">${esc(info.clientName)}　御中</div>
  <div class="from">${esc(OFFICE.name)}${sender ? `<br>担当：${esc(sender)}` : ''}<br><span class="tel">TEL ${OFFICE.tel}　FAX ${OFFICE.fax}</span></div>
  <h1>ご確認のお願い</h1>
  <p>いつもお世話になっております。${info.processMonth ? `${esc(info.processMonth)}分の` : ''}処理にあたり、下記の点についてご確認をお願いいたします。</p>
  <p>「ご回答」の欄にご記入のうえ、ご返送くださいますようお願いいたします。</p>
  <table><thead><tr><th>No.</th><th>ご確認いただきたい内容</th><th>ご回答</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="end">ご不明な点がございましたら、お気軽にお問い合わせください。</div>
</div>
<script>window.onload = function () { setTimeout(function () { print() }, 300) }</script>
</body></html>`)
  w.document.close()
  return true
}

// 顧問先回答用：未回答の質問だけ。回答欄を広く、事務所名・お願いの文を入れる
export async function downloadQuestionAnswerSheet(info: QExcelInfo, items: QExcelItem[], sender: string) {
  const list = items.filter(it => !it.answered)
  if (!list.length) { alert('未回答の質問がありません'); return false }
  const wb = await newBook()
  const ws = wb.addWorksheet('ご確認のお願い')
  const W = [6, 52, 48]
  ws.columns = W.map(width => ({ width }))
  const today = new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())
  const put = (r: number, v: string, o: Parameters<typeof cellStyle>[3] = {}, merge = 'A:C', h?: number) => {
    const [a, b] = merge.split(':'); if (a !== b) ws.mergeCells(`${a}${r}:${b}${r}`)
    cellStyle(ws, r, a.charCodeAt(0) - 64, { wrap: false, ...o }).value = v
    if (h) ws.getRow(r).height = h
  }
  put(1, today, {}, 'A:C')
  ws.getCell('A1').alignment = { horizontal: 'right' }
  put(2, `${info.clientName}　御中`, { bold: true, size: 13 }, 'A:B', 22)
  put(3, OFFICE.name, { size: 11 }, 'C:C')
  ws.getCell('C3').alignment = { horizontal: 'right' }
  put(4, sender ? `担当：${sender}` : '', {}, 'C:C')
  ws.getCell('C4').alignment = { horizontal: 'right' }
  put(5, `TEL ${OFFICE.tel}　FAX ${OFFICE.fax}`, { size: 9 }, 'C:C')
  ws.getCell('C5').alignment = { horizontal: 'right' }
  put(7, 'ご確認のお願い', { bold: true, size: 16, center: true }, 'A:C', 28)
  put(9, `いつもお世話になっております。${info.processMonth ? `${info.processMonth}分の` : ''}処理にあたり、下記の点についてご確認をお願いいたします。`, { wrap: true }, 'A:C', 30)
  put(10, '「ご回答」の欄にご記入のうえ、ご返送くださいますようお願いいたします。', {}, 'A:C')
  const H = 12
  ;['No.', 'ご確認いただきたい内容', 'ご回答'].forEach((h, i) => { cellStyle(ws, H, i + 1, { bold: true, center: true, fill: true, border: true }).value = h })
  ws.getRow(H).height = 20
  list.forEach((it, i) => {
    const r = H + 1 + i
    cellStyle(ws, r, 1, { center: true, border: true }).value = i + 1
    cellStyle(ws, r, 2, { border: true }).value = it.text
    cellStyle(ws, r, 3, { border: true }).value = ''
    ws.getRow(r).height = Math.max(54, rowHeight([{ s: it.text, width: W[1] }]))   // 書き込めるよう高めに
  })
  const end = H + list.length + 2
  put(end, 'ご不明な点がございましたら、お気軽にお問い合わせください。', { size: 9.5 }, 'A:C')
  ws.views = [{ state: 'frozen', ySplit: H }]
  setupPrint(ws, 'C')
  ws.pageSetup.printTitlesRow = `${H}:${H}`
  await save(wb, `ご確認のお願い_${shortName(info.clientName)}_${info.processMonth || info.questionDate}.xlsx`)
  return true
}
