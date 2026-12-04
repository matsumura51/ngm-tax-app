import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/fetchAllRows'

// 施設（会議室①・会議室②・アクア）の二重予約チェック。
// 同じ施設で時間が少しでも重なれば重複（10:00〜11:00 と 11:00〜12:00 のようにちょうど続くのは重複にしない）
export const CHECK_FACILITIES = ['会議室①', '会議室②', 'アクア']

type Row = { id: string; title: string | null; user_name: string | null; facility: string | null; start_datetime: string; end_datetime: string }

const fmt = (iso: string, opt: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', ...opt })

// 重なった予定の一覧を知らせの文にして返す（重なりがなければ null）
export async function facilityConflictMessage(
  supabase: SupabaseClient,
  facilities: string[],
  ranges: { start: string; end: string }[],
  excludeId?: string,
): Promise<string | null> {
  const targets = facilities.filter(f => CHECK_FACILITIES.includes(f))
  if (targets.length === 0 || ranges.length === 0) return null
  const ms = ranges.map(r => ({ s: new Date(r.start).getTime(), e: new Date(r.end).getTime() }))
  const minStart = new Date(Math.min(...ms.map(r => r.s))).toISOString()
  const maxEnd = new Date(Math.max(...ms.map(r => r.e))).toISOString()
  const rows = await fetchAllRows<Row>(() => supabase.from('schedules')
    .select('id, title, user_name, facility, start_datetime, end_datetime')
    .not('facility', 'is', null)
    .lt('start_datetime', maxEnd).gt('end_datetime', minStart)
    .order('id'))

  const lines: string[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    if (excludeId && r.id === excludeId) continue
    const facs = (r.facility || '').split(',').map(f => f.trim())
    const hit = targets.filter(f => facs.includes(f))
    if (hit.length === 0) continue
    const s = new Date(r.start_datetime).getTime(), e = new Date(r.end_datetime).getTime()
    if (!ms.some(x => x.s < e && s < x.e)) continue
    if (seen.has(r.id)) continue
    seen.add(r.id)
    const day = fmt(r.start_datetime, { month: 'numeric', day: 'numeric' })
    const t1 = fmt(r.start_datetime, { hour: '2-digit', minute: '2-digit' })
    const t2 = fmt(r.end_datetime, { hour: '2-digit', minute: '2-digit' })
    lines.push(`・${hit.join('・')}　${day} ${t1}〜${t2}　${(r.user_name || '').trim()}「${r.title || ''}」`)
  }
  if (lines.length === 0) return null
  lines.sort()
  const names = Array.from(new Set(lines.map(l => l.slice(1, l.indexOf('　'))).join('・').split('・')))
  return `${names.join('・')}は既に登録されています。\n${lines.slice(0, 15).join('\n')}${lines.length > 15 ? `\nほか${lines.length - 15}件` : ''}\n\n時間か施設を変えてから保存してください。`
}
