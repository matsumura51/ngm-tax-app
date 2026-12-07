// 送付先の宛先・住所（窓付き封筒・決算のお知らせの送付状で使う）。各行19文字まで（敬称は宛先の最後の行に含めて数える）
export const SEND_LINE_MAX = 19

export const SEND_HONORIFICS = [
  { value: '', label: '自動（法人は御中・個人は様）' },
  { value: '御中', label: '御中' },
  { value: '様', label: '様' },
  { value: 'なし', label: 'なし' },
]

export const charLen = (s: string | null | undefined) => [...String(s ?? '')].length

type SendClient = {
  name?: string | null; entity_type?: string | null
  send_recipient?: string | null; send_recipient2?: string | null; send_honorific?: string | null
}

// 実際に付ける敬称（空＝自動）
export function sendHonorific(c: Pick<SendClient, 'entity_type' | 'send_honorific'>): string {
  const h = (c.send_honorific || '').trim()
  if (h === 'なし') return ''
  if (h) return h
  return (c.entity_type || '').includes('個人') ? '様' : '御中'
}

// 宛先の行（敬称なし）。送付先宛先が空なら顧客名
export function sendRecipientLines(c: SendClient): string[] {
  const l1 = (c.send_recipient || '').trim(), l2 = (c.send_recipient2 || '').trim()
  if (!l1 && !l2) return [(c.name || '').trim()]
  return [l1, l2].filter(Boolean)
}

// 敬称の分だけ、最後の行に入れられる文字数が減る
export const lastLineMax = (honorific: string) => SEND_LINE_MAX - (honorific ? charLen(honorific) + 1 : 0)

const CORP = /^(株式会社|有限会社|合同会社|合資会社|合名会社|一般社団法人|一般財団法人|公益社団法人|公益財団法人|社会福祉法人|医療法人社団|医療法人財団|医療法人|特定非営利活動法人|NPO法人|税理士法人|司法書士法人|行政書士法人|学校法人|宗教法人|\(株\)|\(有\)|㈱|㈲)$/

// 1行の宛先を2行に分ける：最初の空白で分ける。1語目が「株式会社」などだけなら次の空白で分ける
export function splitRecipient(t: string | null | undefined): [string, string] {
  const w = String(t ?? '').trim().split(/[\s　]+/).filter(Boolean)
  if (w.length < 2) return [w.join(''), '']
  const corp = CORP.test(w[0].normalize('NFKC'))
  if (corp && w.length === 2) return [w.join(' '), '']
  const k = corp ? 2 : 1
  return [w.slice(0, k).join(' '), w.slice(k).join(' ')]
}

// 末尾の「様」「御中」を分ける
export function splitTrailingHonorific(t: string | null | undefined): [string, string] {
  const s = String(t ?? '').trim()
  const m = s.match(/^(.*?)[\s　]*(御中|様)$/)
  return m ? [m[1], m[2]] : [s, '']
}

// 住所を最初の空白で2行に分ける
export function splitAddressLine(t: string | null | undefined): [string, string] {
  const s = String(t ?? '').trim()
  const m = s.match(/^(\S+)[\s　]+(.+)$/)
  return m ? [m[1], m[2].trim()] : [s, '']
}

export type SendLinesClient = {
  name?: string | null; entity_type?: string | null
  send_recipient?: string | null; send_recipient2?: string | null; send_recipient3?: string | null; send_honorific?: string | null
  send_address?: string | null; send_address2?: string | null; send_address3?: string | null; send_postal_code?: string | null
  address?: string | null; postal_code?: string | null
}

// 送付状に使う宛先の行（敬称なし）と敬称。2行に分ける前の書き方（1つの欄に「〇〇株式会社　代表取締役〇〇様」）にも対応
export function clientRecipient(c: SendLinesClient): { lines: string[]; honorific: string } {
  let honorific = sendHonorific(c)
  if (!c.send_recipient2 && !c.send_recipient3 && c.send_recipient?.trim()) {
    const [r, h] = splitTrailingHonorific(c.send_recipient)
    if (h && !c.send_honorific) honorific = h
    return { lines: splitRecipient(r).filter(Boolean), honorific }
  }
  const lines = [c.send_recipient, c.send_recipient2, c.send_recipient3].map(l => (l || '').trim()).filter(Boolean)
  return { lines: lines.length ? lines : [(c.name || '').trim()], honorific }
}

// 送付状に使う郵便番号と住所の行。送付先が空なら連絡先の住所
export function clientAddress(c: SendLinesClient): { postal: string; lines: string[] } {
  const useSend = !!(c.send_address || c.send_postal_code)
  if (!useSend) return { postal: c.postal_code || '', lines: splitAddressLine(c.address).filter(Boolean) }
  const lines = (c.send_address2 || c.send_address3)
    ? [c.send_address, c.send_address2, c.send_address3].map(l => (l || '').trim()).filter(Boolean)
    : splitAddressLine(c.send_address).filter(Boolean)
  return { postal: c.send_postal_code || '', lines }
}

// 各行の上限：最後の行だけ敬称を含めて数える
export function lineMaxes(values: (string | null | undefined)[], honorific: string): number[] {
  const last = Math.max(0, ...values.map((v, i) => (v || '').trim() ? i : 0))
  return values.map((_, i) => i === last ? lastLineMax(honorific) : SEND_LINE_MAX)
}
