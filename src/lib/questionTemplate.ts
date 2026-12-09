// 質問事項の定型文：{日付}{金額}{相手先}{月}{期間}{通帳}{カード} などの欄に入れると文ができる
export type QTemplate = { id: string; category: string; title: string; body: string; sort_order: number }

export type FieldKind = 'date' | 'amount' | 'month' | 'period' | 'text'
export type Field = { name: string; kind: FieldKind; hint: string; history: boolean }

const KINDS: Record<string, { kind: FieldKind; hint: string; history?: boolean }> = {
  日付: { kind: 'date', hint: '例：5/15' },
  請求日: { kind: 'date', hint: '例：5/31（「5月分」も可）' },
  入金日: { kind: 'date', hint: '例：6/30' },
  支払日: { kind: 'date', hint: '例：6/10' },
  金額: { kind: 'amount', hint: '例：200000' },
  月: { kind: 'month', hint: '例：5' },
  期間: { kind: 'period', hint: '' },
  相手先: { kind: 'text', hint: '例：〇〇商事' },
  通帳: { kind: 'text', hint: '例：〇〇銀行 〇〇支店 普通', history: true },
  カード: { kind: 'text', hint: '例：〇〇カード（末尾1234）', history: true },
}

export function fieldsOf(body: string): Field[] {
  const seen = new Set<string>()
  const out: Field[] = []
  for (const m of body.matchAll(/\{([^{}]+)\}/g)) {
    const name = m[1].trim()
    if (seen.has(name)) continue
    seen.add(name)
    const k = KINDS[name] || { kind: 'text' as const, hint: '' }
    out.push({ name, kind: k.kind, hint: k.hint, history: !!k.history })
  }
  return out
}

// 「5/15」「5.15」「5月15日」「2026-05-15」→「5月15日」
export function fmtDate(s: string): string {
  const t = s.normalize('NFKC').trim()
  if (!t) return ''
  let m = t.match(/^\d{4}[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (!m) m = t.match(/^(\d{1,2})\s*[/.\-月]\s*(\d{1,2})\s*日?$/)
  if (!m) m = t.match(/^(\d{2})(\d{2})$/)
  if (m) {
    const mo = Number(m[1]), d = Number(m[2])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${mo}月${d}日`
  }
  return t
}

export function fmtAmount(s: string): string {
  const t = s.normalize('NFKC').replace(/[,，円\s]/g, '')
  if (/^-?\d+$/.test(t)) return Number(t).toLocaleString('ja-JP')
  return s.trim()
}

export function fmtMonth(s: string): string {
  const t = s.normalize('NFKC').replace(/月/g, '').trim()
  return /^\d{1,2}$/.test(t) ? String(Number(t)) : t
}

// 値の入れ方：period は「開始|終了」
export function fill(body: string, values: Record<string, string>): string {
  return body.replace(/\{([^{}]+)\}/g, (all, raw: string) => {
    const name = raw.trim()
    const kind = (KINDS[name]?.kind) || 'text'
    const v = values[name] ?? ''
    let out = ''
    if (kind === 'date') out = fmtDate(v)
    else if (kind === 'amount') out = fmtAmount(v)
    else if (kind === 'month') out = fmtMonth(v)
    else if (kind === 'period') {
      const [a = '', b = ''] = v.split('|')
      const fa = fmtDate(a), fb = fmtDate(b)
      out = fa || fb ? `${fa}～${fb}` : ''
    } else out = v.trim()
    return out || name   // 空欄は欄の名前（「支払日」など）をそのまま入れる
  })
}

// 通帳・カードの入力の履歴（顧問先ごと、このパソコンだけ）
const histKey = (client: string, name: string) => `qtpl_hist_${client || '-'}_${name}`
export function getHistory(client: string, name: string): string[] {
  try { return JSON.parse(localStorage.getItem(histKey(client, name)) || '[]') } catch { return [] }
}
export function addHistory(client: string, name: string, v: string) {
  const t = v.trim()
  if (!t) return
  try {
    const list = [t, ...getHistory(client, name).filter(x => x !== t)].slice(0, 20)
    localStorage.setItem(histKey(client, name), JSON.stringify(list))
  } catch { /* ignore */ }
}
