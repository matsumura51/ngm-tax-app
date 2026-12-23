import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  BorderStyle, TabStopType, VerticalAlign, convertMillimetersToTwip as mm,
} from 'docx'

// 送付状（書類送付状・窓付き封筒用・FAX送付状）の Word ファイルを作る

export type CoverKind = 'normal' | 'window' | 'fax'
export const COVER_KINDS: { value: CoverKind; label: string }[] = [
  { value: 'normal', label: '書類送付状（通常）' },
  { value: 'window', label: '書類送付状（窓付き封筒用）' },
  { value: 'fax', label: 'FAX送付状' },
]
export const coverKindLabel = (k: string) => COVER_KINDS.find(c => c.value === k)?.label || k

export const OFFICE = {
  name: '和み税理士法人',
  address1: '東京都町田市南成瀬1-7-9',
  address2: '中里ビル2・3階',
  tel: '042-707-6408',
  fax: '042-707-6409',
}

export const FAX_CHECKS = ['至急！', 'ご参考まで', 'ご確認ください', 'ご返信ください', 'ご回覧ください'] as const

export interface CoverItem { name: string; qty: string }

export interface CoverData {
  kind: CoverKind
  date: string            // YYYY-MM-DD
  recipient: string       // 宛先（会社名・氏名）。改行で2行にできる
  honorific: string       // 御中・様・空
  postalCode: string
  address1: string
  address2: string
  address3: string
  faxNo: string
  telNo: string
  sender: string          // 差出人（ログインしている人）
  subject: string         // 件名（FAX）
  pages: string           // 送付枚数（FAX）
  checks: string[]        // FAX のチェック欄
  items: CoverItem[]
  note: string            // 連絡事項・備考（「以上」の下に見出しを付けて入れる）
  noteLabel?: string      // 備考の見出し：備考／連絡事項（空なら FAX は連絡事項、ほかは備考）
  // 窓付き封筒：宛名の位置（用紙の上端・左端から mm）
  windowTop: number
  windowLeft: number
}

// 宛先の行（最後の行に敬称を付ける）
export function recipientLines(d: Pick<CoverData, 'recipient' | 'honorific'>): string[] {
  const lines = d.recipient.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (lines.length === 0) lines.push('')
  if (d.honorific) lines[lines.length - 1] += '　' + d.honorific
  return lines
}
// 1行にしたもの（送付ログ用）
export const recipientWithHonorific = (d: Pick<CoverData, 'recipient' | 'honorific'>) => recipientLines(d).join('　')

// 令和8年12月7日
export function warekiDate(ymd: string): string {
  if (!ymd) return ''
  const d = new Date(ymd + 'T00:00:00')
  if (isNaN(d.getTime())) return ymd
  return new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(d)
}

// 住所を2行に分ける（最初の空白で分ける。空白が無ければ1行のまま）
export function splitAddress(addr: string | null | undefined): [string, string] {
  const s = (addr || '').trim()
  const m = s.match(/^(\S+)[\s　]+(.+)$/)
  return m ? [m[1], m[2].trim()] : [s, '']
}

const FONT = 'ＭＳ 明朝'
const GOTHIC = 'ＭＳ ゴシック'
const PAGE_W = 210, MARGIN_LR = 20
const CONTENT_W = PAGE_W - MARGIN_LR * 2   // 170mm

type RunOpt = { size?: number; bold?: boolean; font?: string; underline?: boolean }
const run = (text: string, o: RunOpt = {}) => new TextRun({
  text, size: (o.size ?? 10.5) * 2, bold: o.bold, font: o.font ?? FONT,
  underline: o.underline ? {} : undefined,
})
type ParaOpt = RunOpt & { align?: 'left' | 'right' | 'center'; before?: number; after?: number; indentMm?: number }
const ALIGN = { left: AlignmentType.LEFT, right: AlignmentType.RIGHT, center: AlignmentType.CENTER }
function para(text: string | TextRun[], o: ParaOpt = {}) {
  return new Paragraph({
    children: typeof text === 'string' ? [run(text, o)] : text,
    alignment: ALIGN[o.align ?? 'left'],
    spacing: { before: (o.before ?? 0) * 20, after: (o.after ?? 0) * 20 },
    indent: o.indentMm ? { left: mm(o.indentMm) } : undefined,
  })
}
const blank = (n = 1) => Array.from({ length: n }, () => para(''))

// 「・書類名　　　　1部」（部数は右寄せ）。自分で「・」を入れた書類名には足さない。書類が空なら何も出さない
export const bullet = (name: string) => { const t = name.trim(); return /^[・･]/.test(t) ? t : `・${t}` }
function itemParas(items: CoverItem[], indentMm = 10): Paragraph[] {
  const list = items.filter(i => i.name.trim())
  return list.map(i => new Paragraph({
    children: [run(bullet(i.name)), ...(i.qty.trim() ? [new TextRun({ text: '\t', font: FONT }), run(/^\d+$/.test(i.qty.trim()) ? `${i.qty.trim()}部` : i.qty.trim())] : [])],
    indent: { left: mm(indentMm) },
    tabStops: [{ type: TabStopType.RIGHT, position: mm(CONTENT_W - 15) }],
    spacing: { after: 60 },
  }))
}

export const NOTE_LABELS = ['備考', '連絡事項']
export const noteLabelOf = (d: Pick<CoverData, 'kind' | 'noteLabel'>) => d.noteLabel || (d.kind === 'fax' ? '連絡事項' : '備考')
// 「以上」の下：1行あけて見出し（備考／連絡事項）、その下に1文字下げて入力した改行のとおり
function noteParas(d: CoverData): Paragraph[] {
  if (!d.note.trim()) return []
  return [...blank(1), para(noteLabelOf(d)), ...d.note.replace(/\s+$/, '').split(/\r?\n/).map(l => para(l, { indentMm: 4 }))]
}

// 差出人（事務所名・担当者・住所・TEL・FAX）右寄せのかたまり
function senderBlock(d: CoverData): Paragraph[] {
  return [
    para(OFFICE.name, { align: 'right', size: 12 }),
    ...(d.sender.trim() ? [para(d.sender.trim(), { align: 'right', size: 11 })] : []),
    para(OFFICE.address1, { align: 'right', size: 9.5 }),
    para(OFFICE.address2, { align: 'right', size: 9.5 }),
    para(`TEL　${OFFICE.tel}`, { align: 'right', size: 9.5 }),
    para(`FAX　${OFFICE.fax}`, { align: 'right', size: 9.5 }),
  ]
}

// 拝啓〜以上（通常・窓付き共通）
function letterBody(d: CoverData): Paragraph[] {
  return [
    para('書類送付のご案内', { align: 'center', size: 16, bold: true, before: 12, after: 12 }),
    para('拝啓'),
    para('　時下、ますますご清栄のこととお喜び申しあげます。'),
    para('　平素は格別のお引き立てを賜り、まことにありがとうございます。'),
    para('　さて、下記の書類を同封して送付いたしますので、ご査収お願い致します。'),
    ...blank(1),
    para('敬具', { align: 'right' }),
    para('記', { align: 'center', before: 6, after: 6 }),
    ...itemParas(d.items),
    ...blank(1),
    para('以上', { align: 'right' }),
    ...noteParas(d),
  ]
}

function normalDoc(d: CoverData): Paragraph[] {
  return [
    para(warekiDate(d.date), { align: 'right' }),
    ...blank(1),
    // 下線は一番下の行（敬称の行）だけ
    ...recipientLines(d).map((l, i, a) => para([run(l, { size: 14, underline: i === a.length - 1 })], { after: 2 })),
    ...blank(1),
    ...senderBlock(d),
    ...letterBody(d),
  ]
}

// 窓付き封筒（長3）：用紙の上端・左端から指定した位置に〒・住所・宛名を置く
const PAGE_TOP = 10
function windowDoc(d: CoverData): Paragraph[] {
  const indent = Math.max(0, d.windowLeft - MARGIN_LR)
  const first = Math.max(0, d.windowTop - PAGE_TOP)
  const zip = d.postalCode.trim().replace(/^〒/, '')
  const addrLines = [d.address1, d.address2, d.address3 || ''].map(l => l.trim()).filter(Boolean)
  const recLines = recipientLines(d)
  // 〒・住所・宛名の合計が6行以上なら、窓からはみ出さないよう少し小さくする
  const small = 1 + addrLines.length + recLines.length >= 6
  const aSize = small ? 10 : 11, rSize = small ? 12 : 14
  const addr: Paragraph[] = [
    // 1行目の前に空きを入れて、窓の位置に合わせる
    new Paragraph({
      children: [run(zip ? `〒${zip}` : '', { size: aSize })],
      indent: { left: mm(indent) },
      spacing: { before: Math.round(mm(first)) },
    }),
    ...addrLines.map(l => para(l, { indentMm: indent, size: aSize })),
    ...recLines.map((l, i) => para([run(l, { size: rSize })], { indentMm: indent, before: i === 0 ? 6 : 0 })),
  ]
  return [
    ...addr,
    ...blank(1),
    para(warekiDate(d.date), { align: 'right', before: 6 }),
    ...senderBlock(d),
    ...letterBody(d),
  ]
}

// FAX送付状
const BORDER = { style: BorderStyle.SINGLE, size: 6, color: '000000' }
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
function cell(text: string | string[], wMm: number, o: { shade?: boolean; bold?: boolean } = {}) {
  return new TableCell({
    children: (Array.isArray(text) ? text : [text]).map(t => para(t, { font: GOTHIC, size: 10.5, bold: o.bold })),
    width: { size: mm(wMm), type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    shading: o.shade ? { fill: 'E7E6E6' } : undefined,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER },
  })
}
function faxDoc(d: CoverData): (Paragraph | Table)[] {
  const L = 25, V = CONTENT_W / 2 - L
  const row = (a: string, av: string | string[], b: string, bv: string) => new TableRow({
    children: [cell(a, L, { shade: true }), cell(av, V), cell(b, L, { shade: true }), cell(bv, V)],
  })
  const header = new Table({
    width: { size: mm(CONTENT_W), type: WidthType.DXA },
    columnWidths: [mm(CONTENT_W * 0.45), mm(CONTENT_W * 0.55)],
    rows: [new TableRow({
      children: [
        new TableCell({
          children: [para('FAX', { font: GOTHIC, size: 36, bold: true })],
          width: { size: mm(CONTENT_W * 0.45), type: WidthType.DXA },
          verticalAlign: VerticalAlign.BOTTOM,
          borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
        }),
        new TableCell({
          children: [
            para(OFFICE.name, { align: 'right', size: 14, font: GOTHIC, bold: true }),
            para(`${OFFICE.address1}${OFFICE.address2}`, { align: 'right', size: 9, font: GOTHIC }),
            para(`TEL ${OFFICE.tel}　FAX ${OFFICE.fax}`, { align: 'right', size: 9, font: GOTHIC }),
          ],
          width: { size: mm(CONTENT_W * 0.55), type: WidthType.DXA },
          verticalAlign: VerticalAlign.BOTTOM,
          borders: { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER },
        }),
      ],
    })],
  })
  const info = new Table({
    width: { size: mm(CONTENT_W), type: WidthType.DXA },
    columnWidths: [mm(L), mm(V), mm(L), mm(V)],
    rows: [
      row('送付先', recipientLines(d), '発信元', d.sender),
      row('FAX番号', d.faxNo, '送付枚数', `${d.pages.trim() || '　'}枚（本状を含む）`),
      row('電話番号', d.telNo, '日付', warekiDate(d.date)),
      new TableRow({ children: [cell('件名', L, { shade: true }), new TableCell({
        children: [para(d.subject, { font: GOTHIC })], columnSpan: 3,
        width: { size: mm(CONTENT_W - L), type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 80, bottom: 80, left: 100, right: 100 },
        borders: { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER },
      })] }),
    ],
  })
  const checks = para(FAX_CHECKS.map(c => `${d.checks.includes(c) ? '■' : '□'} ${c}`).join('　　'), { font: GOTHIC, size: 10.5, before: 10, after: 6 })
  return [
    header,
    para('', { after: 4 }),
    new Paragraph({ children: [], border: { bottom: { style: BorderStyle.DOUBLE, size: 6, color: '000000', space: 1 } } }),
    para('', { after: 6 }),
    info,
    checks,
    para('■ 連絡事項', { font: GOTHIC, bold: true, before: 10, after: 6 }),
    para('　お世話になっております。'),
    para('　下記の書類をＦＡＸしますので、ご査収お願い致します。'),
    ...blank(1),
    ...itemParas(d.items),
    ...blank(1),
    para('　以上よろしくお願い致します。'),
    ...noteParas(d),
  ]
}

// 1社でも複数社でも。複数社は1社1ページ（セクションごとに改ページ）
export async function buildCoverDocx(input: CoverData | CoverData[]): Promise<Blob> {
  const list = Array.isArray(input) ? input : [input]
  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    sections: list.map(d => ({
      properties: {
        page: {
          size: { width: mm(210), height: mm(297) },
          margin: { top: mm(d.kind === 'window' ? PAGE_TOP : 20), bottom: mm(15), left: mm(MARGIN_LR), right: mm(MARGIN_LR) },
        },
      },
      children: d.kind === 'fax' ? faxDoc(d) : d.kind === 'window' ? windowDoc(d) : normalDoc(d),
    })),
  })
  return Packer.toBlob(doc)
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ファイル名に使えない文字を除く
export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|\r\n]/g, '').trim().slice(0, 40) || '送付状'

export interface CoverLog {
  id: string
  kind: CoverKind
  sent_date: string
  client_id: string | null
  client_code: string | null
  partner_id: string | null
  recipient: string
  items: CoverItem[]
  subject: string | null
  note: string | null
  sender: string | null
  updated_by: string | null
  data?: Partial<CoverData> | null   // 作ったときの内容（編集して送付する用。古いログには無い）
  created_at: string
  updated_at: string
}

export interface CoverPartner {
  id: string
  name: string
  honorific: string | null
  postal_code: string | null
  address1: string | null
  address2: string | null
  tel: string | null
  fax: string | null
  notes: string | null
}
