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
