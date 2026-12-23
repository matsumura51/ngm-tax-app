'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Pencil, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/fetchAllRows'
import { COVER_KINDS, CoverLog, coverKindLabel } from '@/lib/coverLetter'

const fc = 'border border-gray-300 rounded-lg px-3 py-1.5 text-sm'
type SortKey = 'sent_date' | 'kind' | 'client_code' | 'recipient' | 'items' | 'sender'

const itemsText = (l: CoverLog) => (l.items || []).map(i => `${i.name}${i.qty ? ` ${/^\d+$/.test(i.qty) ? i.qty + '部' : i.qty}` : ''}`).join('、')

// 送付ログ（clientId を渡すとその顧問先だけ）。onEdit：「編集して送付」を押したとき
export default function CoverLetterLogs({ clientId, reloadKey = 0, onEdit }: { clientId?: string; reloadKey?: number; onEdit?: (l: CoverLog) => void }) {
  const [logs, setLogs] = useState<CoverLog[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'sent_date', dir: 'desc' })
  const [userName, setUserName] = useState('')

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data } = await supabase.from('users').select('name').eq('id', user.id).maybeSingle()
      setUserName((data?.name || '').trim())
    })
  }, [])

  useEffect(() => { load() }, [clientId, reloadKey])

  async function load() {
    setLoading(true)
    const supabase = createClient()
    const rows = await fetchAllRows<CoverLog>(() => {
      let qq = supabase.from('cover_letter_logs').select('*').order('sent_date', { ascending: false }).order('id')
      if (clientId) qq = qq.eq('client_id', clientId)
      return qq
    })
    setLogs(rows)
    setLoading(false)
  }

  async function changeDate(l: CoverLog, v: string) {
    if (!v) return
    const supabase = createClient()
    const { error } = await supabase.from('cover_letter_logs').update({ sent_date: v, updated_by: userName || null, updated_at: new Date().toISOString() }).eq('id', l.id)
    if (error) { alert('保存エラー: ' + error.message); return }
    setLogs(ls => ls.map(x => x.id === l.id ? { ...x, sent_date: v } : x))
  }

  async function remove(l: CoverLog) {
    if (!confirm(`${l.sent_date}「${l.recipient}」の送付ログを削除しますか？`)) return
    const supabase = createClient()
    const { error } = await supabase.from('cover_letter_logs').delete().eq('id', l.id)
    if (error) { alert('削除エラー: ' + error.message); return }
    setLogs(ls => ls.filter(x => x.id !== l.id))
  }

  function clickSort(key: SortKey) {
    setSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'sent_date' ? 'desc' : 'asc' })
  }

  const shown = useMemo(() => {
    const norm = (s: string) => s.normalize('NFKC').toLowerCase()
    const kw = norm(q.trim())
    const list = logs.filter(l => {
      if (kind && l.kind !== kind) return false
      if (from && l.sent_date < from) return false
      if (to && l.sent_date > to) return false
      if (kw && ![l.recipient, l.client_code || '', itemsText(l), l.sender || '', l.subject || '', l.note || ''].some(t => norm(t).includes(kw))) return false
      return true
    })
    const val = (l: CoverLog): string => sort.key === 'items' ? itemsText(l) : sort.key === 'kind' ? coverKindLabel(l.kind) : String(l[sort.key] ?? '')
    const sign = sort.dir === 'asc' ? 1 : -1
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b)
      if (!va && vb) return 1
      if (va && !vb) return -1
      const c = va.localeCompare(vb, 'ja')
      if (c !== 0) return c * sign
      return b.created_at.localeCompare(a.created_at)
    })
  }, [logs, q, kind, from, to, sort])

  const th = (key: SortKey, label: string, cls = '') => (
    <th className={`px-3 py-2 text-left cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap ${cls}`} onClick={() => clickSort(key)} title="押すと並べ替え">
      {label}{sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
    </th>
  )

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input className={fc + ' w-64'} placeholder="宛先・書類・差出人・件名で検索" value={q} onChange={e => setQ(e.target.value)} />
        <select className={fc} value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">種類：すべて</option>
          {COVER_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
        <input type="date" className={fc} value={from} onChange={e => setFrom(e.target.value)} title="日付（から）" />
        <span className="text-gray-400">〜</span>
        <input type="date" className={fc} value={to} onChange={e => setTo(e.target.value)} title="日付（まで）" />
        {(q || kind || from || to) && (
          <button onClick={() => { setQ(''); setKind(''); setFrom(''); setTo('') }} className="text-xs text-gray-500 hover:underline">クリア</button>
        )}
        <span className="ml-auto text-xs text-gray-400">{shown.length}件</span>
      </div>
      <div className="bg-white rounded-xl shadow overflow-x-auto">
        {loading ? (
          <div className="text-center py-10 text-gray-400 text-sm">読み込み中...</div>
        ) : shown.length === 0 ? (
          <div className="text-center py-10 text-gray-400 text-sm">送付ログがありません</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 border-b">
              <tr>
                {th('sent_date', '日付', 'w-36')}
                {th('kind', '種類', 'w-44')}
                {!clientId && th('client_code', '顧客コード', 'w-24')}
                {th('recipient', '宛先')}
                {th('items', '送った書類')}
                {th('sender', '差出人', 'w-28')}
                <th className={onEdit ? 'w-36' : 'w-10'}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map(l => (
                <tr key={l.id} className="hover:bg-gray-50 group align-top">
                  <td className="px-3 py-2">
                    <input type="date" className="border border-transparent hover:border-gray-300 rounded px-1 py-0.5 text-sm bg-transparent"
                      value={l.sent_date} onChange={e => changeDate(l, e.target.value)} title="日付を直せます" />
                  </td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{coverKindLabel(l.kind)}</td>
                  {!clientId && (
                    <td className="px-3 py-2 font-mono text-xs text-gray-500">
                      {l.client_id ? <Link href={`/clients/${l.client_id}`} className="hover:text-blue-600">{l.client_code}</Link> : (l.partner_id ? <span className="text-gray-400">取引先</span> : '')}
                    </td>
                  )}
                  <td className="px-3 py-2 text-gray-800">{l.recipient}{l.subject ? <div className="text-xs text-gray-400">件名：{l.subject}</div> : null}</td>
                  <td className="px-3 py-2 text-gray-600">{itemsText(l)}{l.note ? <div className="text-xs text-gray-400 whitespace-pre-wrap line-clamp-2">{l.note}</div> : null}</td>
                  <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{l.sender}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {onEdit && (
                      <button onClick={() => onEdit(l)} title="この内容を入れて送付状を作り直します（元のログは残ります）"
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 mr-2 border border-blue-200 text-blue-700 rounded hover:bg-blue-50"><Pencil size={12} /> 編集して送付</button>
                    )}
                    <button onClick={() => remove(l)} className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500"><Trash2 size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
