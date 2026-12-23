// 送付状を印刷用の画面（A4・Word と同じ配置）で開く。ブラウザの印刷で「PDFに保存」すれば PDF になる
import { CoverData, CoverItem, FAX_CHECKS, OFFICE, bullet, recipientLines, warekiDate } from '@/lib/coverLetter'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const MARGIN_LR = 20, PAGE_TOP = 10
const CONTENT_W = 210 - MARGIN_LR * 2

type PO = { size?: number; bold?: boolean; align?: 'left' | 'right' | 'center'; before?: number; after?: number; indent?: number; underline?: boolean; gothic?: boolean }
function p(text: string, o: PO = {}) {
  const st = [
    `font-size:${o.size ?? 10.5}pt`, o.bold ? 'font-weight:bold' : '', `text-align:${o.align ?? 'left'}`,
    o.before ? `margin-top:${o.before}pt` : '', o.after ? `margin-bottom:${o.after}pt` : '',
    o.indent ? `margin-left:${o.indent}mm` : '', o.gothic ? 'font-family:var(--gothic)' : '',
  ].filter(Boolean).join(';')
  const t = text ? esc(text) : '&nbsp;'
  return `<p style="${st}">${o.underline ? `<u>${t}</u>` : t}</p>`
}
const blank = (n = 1) => Array.from({ length: n }, () => p('')).join('')

// 書類名の頭に「・」（自分で入れたものには足さない）。書類が空なら何も出さない
function items(list: CoverItem[], indent = 10) {
  const rows = list.filter(i => i.name.trim())
  return rows.map(i => {
    const q = i.qty.trim(), qty = q ? (/^\d+$/.test(q) ? `${q}部` : q) : ''
    return `<div class="item" style="margin-left:${indent}mm;width:${CONTENT_W - 15 - indent}mm"><span>${esc(bullet(i.name))}</span><span>${esc(qty)}</span></div>`
  }).join('')
}
const hasItems = (d: CoverData) => d.items.some(i => i.name.trim())
const note = (s: string, indent = 0) => s.trim() ? s.split(/\r?\n/).map(l => p(l, { indent })).join('') : ''

function sender(d: CoverData) {
  return [
    p(OFFICE.name, { align: 'right', size: 12 }),
    d.sender.trim() ? p(d.sender.trim(), { align: 'right', size: 11 }) : '',
    p(OFFICE.address1, { align: 'right', size: 9.5 }),
    p(OFFICE.address2, { align: 'right', size: 9.5 }),
    p(`TEL　${OFFICE.tel}`, { align: 'right', size: 9.5 }),
    p(`FAX　${OFFICE.fax}`, { align: 'right', size: 9.5 }),
  ].join('')
}

function body(d: CoverData) {
  return [
    p('書類送付のご案内', { align: 'center', size: 16, bold: true, before: 12, after: 12 }),
    p('拝啓'),
    p('　時下、ますますご清栄のこととお喜び申しあげます。'),
    p('　平素は格別のお引き立てを賜り、まことにありがとうございます。'),
    p('　さて、下記の書類を同封して送付いたしますので、ご査収お願い致します。'),
    blank(1),
    p('敬具', { align: 'right' }),
    p('記', { align: 'center', before: 6, after: 6 }),
    items(d.items),
    d.note.trim() ? (hasItems(d) ? blank(1) : '') + note(d.note, 10) : '',
    blank(1),
    p('以上', { align: 'right' }),
  ].join('')
}

function normalPage(d: CoverData) {
  // 下線は一番下の行（敬称の行）だけ
  const rec = recipientLines(d).map((l, i, a) => p(l, { size: 14, underline: i === a.length - 1, after: 2 })).join('')
  return `<div class="page" style="padding-top:20mm">${p(warekiDate(d.date), { align: 'right' })}${blank(1)}${rec}${blank(1)}${sender(d)}${body(d)}</div>`
}

export function windowLines(d: CoverData) {
  const zip = d.postalCode.trim().replace(/^〒/, '')
  const addr = [d.address1, d.address2, d.address3 || ''].map(l => l.trim()).filter(Boolean)
  const rec = recipientLines(d)
  // 〒・住所・宛名の合計が6行以上なら少し小さくする（Word と同じ）
  const small = 1 + addr.length + rec.length >= 6
  return { zip, addr, rec, aSize: small ? 10 : 11, rSize: small ? 12 : 14 }
}

function windowPage(d: CoverData) {
  const { zip, addr, rec, aSize, rSize } = windowLines(d)
  const indent = Math.max(0, d.windowLeft - MARGIN_LR), first = Math.max(0, d.windowTop - PAGE_TOP)
  const head = `<div style="margin-top:${first}mm">${p(zip ? `〒${zip}` : '', { size: aSize, indent })}`
    + addr.map(l => p(l, { size: aSize, indent })).join('')
    + rec.map((l, i) => p(l, { size: rSize, indent, before: i === 0 ? 6 : 0 })).join('') + '</div>'
  return `<div class="page" style="padding-top:${PAGE_TOP}mm">${head}${blank(1)}${p(warekiDate(d.date), { align: 'right', before: 6 })}${sender(d)}${body(d)}</div>`
}

function faxPage(d: CoverData) {
  const td = (t: string | string[], w: number, shade = false) =>
    `<td style="width:${w}mm${shade ? ';background:#E7E6E6' : ''}">${(Array.isArray(t) ? t : [t]).map(x => esc(x) || '&nbsp;').join('<br>')}</td>`
  const L = 25, V = CONTENT_W / 2 - L
  const info = `<table class="info">
    <tr>${td('送付先', L, true)}${td(recipientLines(d), V)}${td('発信元', L, true)}${td(d.sender, V)}</tr>
    <tr>${td('FAX番号', L, true)}${td(d.faxNo, V)}${td('送付枚数', L, true)}${td(`${d.pages.trim() || '　'}枚（本状を含む）`, V)}</tr>
    <tr>${td('電話番号', L, true)}${td(d.telNo, V)}${td('日付', L, true)}${td(warekiDate(d.date), V)}</tr>
    <tr>${td('件名', L, true)}<td colspan="3">${esc(d.subject) || '&nbsp;'}</td></tr>
  </table>`
  const header = `<table class="head"><tr>
    <td style="width:45%;vertical-align:bottom">${p('FAX', { size: 36, bold: true, gothic: true })}</td>
    <td style="vertical-align:bottom">${p(OFFICE.name, { align: 'right', size: 14, bold: true, gothic: true })}${p(`${OFFICE.address1}${OFFICE.address2}`, { align: 'right', size: 9, gothic: true })}${p(`TEL ${OFFICE.tel}　FAX ${OFFICE.fax}`, { align: 'right', size: 9, gothic: true })}</td>
  </tr></table>`
  const checks = p(FAX_CHECKS.map(c => `${d.checks.includes(c) ? '■' : '□'} ${c}`).join('　　'), { gothic: true, before: 10, after: 6 })
  return `<div class="page" style="padding-top:20mm">${header}<div style="height:4pt"></div><div class="dbl"></div><div style="height:6pt"></div>${info}${checks}`
    + p('■ 連絡事項', { gothic: true, bold: true, before: 10, after: 6 })
    + p('　お世話になっております。') + p('　下記の書類をＦＡＸしますので、ご査収お願い致します。') + blank(1)
    + items(d.items) + (d.note.trim() ? (hasItems(d) ? blank(1) : '') + note(d.note, 5) : '') + blank(1) + p('　以上よろしくお願い致します。') + '</div>'
}

const pageHtml = (d: CoverData) => d.kind === 'fax' ? faxPage(d) : d.kind === 'window' ? windowPage(d) : normalPage(d)

// 送付状のHTML（印刷用の画面と、作成画面のプレビューで同じものを使う）
// preview：上の帯・自動の印刷を出さず、画面の幅に合わせて縮める
export function coverHtml(docs: CoverData[], title: string, preview = false) {
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  :root { --mincho: "ＭＳ 明朝","MS Mincho","Yu Mincho","Hiragino Mincho ProN",serif; --gothic: "ＭＳ ゴシック","MS Gothic","Yu Gothic",sans-serif; }
  @page { size: A4; margin: 0 }
  * { box-sizing: border-box }
  body { margin: 0; background: #e5e7eb; font-family: var(--mincho); color: #000${preview ? "; padding: 1px 0" : ""} }
  p { margin: 0; line-height: 1.3; white-space: pre-wrap }
  .page { width: 210mm; height: 297mm; padding: 20mm ${MARGIN_LR}mm 15mm; margin: ${preview ? "6mm" : "10mm"} auto; background: #fff; overflow: hidden; box-shadow: 0 1px 4px rgba(0,0,0,.2) }
  .item { display: flex; justify-content: space-between; font-size: 10.5pt; line-height: 1.3; margin-bottom: 3pt }
  table { border-collapse: collapse; width: ${CONTENT_W}mm }
  table.info td { border: 1px solid #000; padding: 4pt 5pt; font-family: var(--gothic); font-size: 10.5pt; vertical-align: middle }
  .dbl { border-bottom: 3px double #000 }
  .bar { position: sticky; top: 0; background: #1f2937; color: #fff; padding: 8px 16px; font: 14px sans-serif; display: flex; gap: 12px; align-items: center; z-index: 1 }
  .bar button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 6px 14px; font-size: 14px; cursor: pointer }
  @media print { body { background: #fff } .bar { display: none } .page { margin: 0; box-shadow: none; page-break-after: always } .page:last-child { page-break-after: auto } }
</style></head><body>
${preview ? "" : `<div class="bar"><button onclick="print()">印刷・PDFに保存</button><span>印刷の画面で「送信先」を「PDFに保存」にするとPDFになります（${docs.length}ページ）。「余白」は「なし」、「ヘッダーとフッター」はオフにしてください。</span></div>`}
${docs.map(pageHtml).join("")}
${preview ? "" : "<script>window.onload = function () { setTimeout(function () { print() }, 300) }<\/script>"}
</body></html>`
}

// 新しい画面で開いて印刷の画面を出す（クリックの処理の中ですぐ呼ぶこと。後からだとポップアップが止められる）
export function openCoverPrint(docs: CoverData[], title: string) {
  const w = window.open("", "_blank")
  if (!w) { alert("印刷用の画面を開けませんでした。ブラウザのポップアップを許可してください"); return false }
  w.document.write(coverHtml(docs, title))
  w.document.close()
  return true
}
