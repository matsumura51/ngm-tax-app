'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { DailyReport, DailyReportDetail } from '@/lib/types'
import { fetchAllRows, fetchAllRowsParallel } from '@/lib/fetchAllRows'
import { useSessionState } from '@/lib/useSessionState'
import { Plus, ChevronDown, ChevronRight, Search, X } from 'lucide-react'

// 更新日時を日本時間の「M/D HH:mm」で表示
function fmtUpdated(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

const PAGE = 50
// 一覧の1行目に使う列だけを取る（本文は明細を開いたときに取る）。
// 日報と明細は別々に取る：1回の問い合わせでまとめて取ると、DBが全日報分の明細を突き合わせてから並べ替えるため遅かった（50件でも約2秒）
const LIST_SELECT = 'id, user_id, user_name, date, important_report, performance_activity, total_hours, unread_check, created_at, updated_at'
type BodyRow = Pick<DailyReportDetail, 'sort_order' | 'work_time' | 'task_type' | 'subject' | 'details' | 'client_name' | 'report_content'>
type SumRow = Pick<DailyReportDetail, 'report_id' | 'sort_order' | 'work_time' | 'task_type'>

// 日報IDごとの明細（業務区分・時間だけ）。IDを100件ずつに分けて同時に取る（URLが長くなりすぎないように）
async function fetchSummaries(ids: string[]): Promise<Record<string, DailyReportDetail[]>> {
  const supabase = createClient()
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100))
  const parts = await Promise.all(chunks.map(c => fetchAllRows<SumRow>(() =>
    supabase.from('daily_report_details').select('report_id, sort_order, work_time, task_type')
      .in('report_id', c).order('report_id').order('sort_order').order('id'))))
  const map: Record<string, DailyReportDetail[]> = {}
  for (const id of ids) map[id] = []
  for (const d of parts.flat()) map[d.report_id]?.push(d as DailyReportDetail)
  return map
}

function listQuery() {
  return createClient().from('daily_reports')
    .select(LIST_SELECT)
    // 日付の新しい順。同じ日付の中は更新順（最後に作成・編集した日報が上）
    .order('date', { ascending: false })
    .order('updated_at', { ascending: false, nullsFirst: false })
    .order('id')
}

export default function DailyReportsPage() {
  const [reports, setReports] = useState<DailyReport[]>([])
  const [loading, setLoading] = useState(true)
  const [detailsMap, setDetailsMap] = useState<Record<string, DailyReportDetail[]>>({})
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  // 条件なしで開いたときは新しい順に PAGE 件ずつ表示する（「さらに表示」で追加）。検索したときは全件
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  // 明細を開いたときに取る本文（処理期間・顧客名・作業内容）。日報IDごと
  const [bodyMap, setBodyMap] = useState<Record<string, BodyRow[] | 'loading'>>({})

  // 検索条件
  const [dateFrom, setDateFrom] = useSessionState('dailyReports_dateFrom', '')
  const [dateTo, setDateTo] = useSessionState('dailyReports_dateTo', '')
  const [staffName, setStaffName] = useSessionState('dailyReports_staffName', '')
  const [clientName, setClientName] = useSessionState('dailyReports_clientName', '')
  const [staffOptions, setStaffOptions] = useState<string[]>([])

  useEffect(() => {
    // スタッフ一覧をusersテーブルから取得
    createClient().from('users').select('name').order('name').then(({ data }) => {
      setStaffOptions((data || []).map(u => u.name).filter(Boolean))
    })
    load()
  }, [])

  async function load(params?: { dateFrom?: string; dateTo?: string; staffName?: string; clientName?: string }) {
    setLoading(true)
    const supabase = createClient()
    const df = params?.dateFrom ?? dateFrom
    const dt = params?.dateTo ?? dateTo
    const sn = params?.staffName ?? staffName
    const cn = (params?.clientName ?? clientName).normalize('NFKC')

    // 顧客名で絞り込む場合は、まずdaily_report_detailsから該当する日報IDを集める
    let clientMatchedReportIds: string[] | null = null
    if (cn) {
      const matches = await fetchAllRows<{ report_id: string }>(() =>
        supabase.from('daily_report_details').select('report_id').ilike('client_name', `%${cn}%`))
      clientMatchedReportIds = Array.from(new Set(matches.map(m => m.report_id)))
      if (clientMatchedReportIds.length === 0) {
        setReports([]); setDetailsMap({}); setLoading(false); return
      }
    }

    const filtered = !!(df || dt || sn || cn)
    function buildQuery() {
      let q = listQuery()
      if (df) q = q.gte('date', df)
      if (dt) q = q.lte('date', dt)
      if (sn) q = q.eq('user_name', sn)
      if (clientMatchedReportIds) q = q.in('id', clientMatchedReportIds)
      return q
    }

    // 検索条件があるときはすべての日報から全件、条件なしのときは新しい順に PAGE 件だけ
    let reps: DailyReport[]
    if (filtered) {
      reps = await fetchAllRowsParallel<DailyReport>(buildQuery as never)
      setHasMore(false)
    } else {
      const { data } = await buildQuery().range(0, PAGE - 1)
      reps = (data || []) as DailyReport[]
      setHasMore(reps.length === PAGE)
    }
    const map = await fetchSummaries(reps.map(r => r.id))
    setReports(reps)
    setDetailsMap(map)
    setExpandedIds(new Set())
    setBodyMap({})
    setLoading(false)
  }

  // 「さらに表示」：条件なしの一覧の続きを PAGE 件取る
  async function loadMore() {
    setLoadingMore(true)
    const { data } = await listQuery().range(reports.length, reports.length + PAGE - 1)
    const rows = (data || []) as DailyReport[]
    // 取得の合間に新しい日報が増えて同じ日報が重なることがあるため、表示済みのものは除く
    const shown = new Set(reports.map(r => r.id))
    const reps = rows.filter(r => !shown.has(r.id))
    const map = await fetchSummaries(reps.map(r => r.id))
    setReports(prev => [...prev, ...reps])
    setDetailsMap(prev => ({ ...prev, ...map }))
    setHasMore(rows.length === PAGE)
    setLoadingMore(false)
  }

  // 明細を開いたときに、その日報の本文を取る（一度取ったものは使い回す）
  async function loadBody(id: string) {
    if (bodyMap[id]) return
    setBodyMap(prev => ({ ...prev, [id]: 'loading' }))
    const { data } = await createClient().from('daily_report_details')
      .select('sort_order, work_time, task_type, subject, details, client_name, report_content')
      .eq('report_id', id).order('sort_order')
    setBodyMap(prev => ({ ...prev, [id]: (data || []) as BodyRow[] }))
  }

  function search() { load() }

  function clear() {
    setDateFrom(''); setDateTo(''); setStaffName(''); setClientName('')
    load({ dateFrom: '', dateTo: '', staffName: '', clientName: '' })
  }

  function buildTaskSummary(details: DailyReportDetail[]): string {
    const map: Record<string, number> = {}
    const order: string[] = []
    for (const d of details) {
      if (!d.task_type) continue
      if (!(d.task_type in map)) { map[d.task_type] = 0; order.push(d.task_type) }
      const parts = (d.work_time || '').split(':')
      if (parts.length === 2) {
        const h = parseInt(parts[0]), m = parseInt(parts[1])
        if (!isNaN(h) && !isNaN(m)) map[d.task_type] += h * 60 + m
      }
    }
    if (order.length === 0) return ''
    return order.map(type => {
      const mins = map[type]
      return mins === 0 ? type : `${type} ${Math.floor(mins / 60)}:${(mins % 60).toString().padStart(2, '0')}`
    }).join(' · ')
  }

  function toggleExpand(id: string) {
    setExpandedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
    if (!expandedIds.has(id)) loadBody(id)
  }

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-800">日報</h1>
        <Link href="/daily-reports/new"
          className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-medium">
          <Plus size={16} /> 新規作成
        </Link>
      </div>

      {/* 検索フォーム */}
      <div className="bg-white rounded-xl shadow p-4 mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">日付（から）</label>
            <input type="date" className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
              value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && search()} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">日付（まで）</label>
            <input type="date" className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
              value={dateTo} onChange={e => setDateTo(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && search()} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">担当者</label>
            <select className="border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700 min-w-[140px]"
              value={staffName} onChange={e => setStaffName(e.target.value)}>
              <option value="">全員</option>
              {staffOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">顧客名</label>
            <input className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
              placeholder="顧客名（部分一致）" value={clientName} onChange={e => setClientName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && search()} />
          </div>
          <div className="flex gap-2">
            <button onClick={search}
              className="flex items-center gap-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm">
              <Search size={14} /> 検索
            </button>
            <button onClick={clear}
              className="flex items-center gap-1 px-4 py-2 border border-gray-300 text-gray-600 rounded-lg text-sm hover:bg-gray-50">
              <X size={14} /> クリア
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow overflow-hidden">
        {loading ? (
          <div className="text-center py-12 text-gray-400">読み込み中...</div>
        ) : reports.length === 0 ? (
          <div className="text-center py-12 text-gray-400">日報がありません</div>
        ) : (
          <>
            <div className="px-6 py-2 text-xs text-gray-400 border-b border-gray-100">
              {hasMore ? `新しい順に${reports.length}件を表示中（検索するとすべての日報から探します）` : `${reports.length}件`}
            </div>
            <ul className="divide-y divide-gray-100">
              {reports.map(r => {
                const expanded = expandedIds.has(r.id)
                const details = detailsMap[r.id] || []
                const body = bodyMap[r.id]
                const summary = buildTaskSummary(details) || r.important_report || r.performance_activity || ''
                return (
                  <li key={r.id}>
                    <div className="flex items-center px-6 py-3 gap-3 hover:bg-gray-50 transition">
                      <Link href={`/daily-reports/${r.id}`} className="shrink-0 w-56">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-gray-800 text-sm">{r.date}</span>
                          <span className="text-sm text-gray-500">{r.user_name}</span>
                          {r.updated_at && (
                            <span className="text-[11px] text-gray-400">更新 {fmtUpdated(r.updated_at)}</span>
                          )}
                          {r.unread_check === '未チェック' && (
                            <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full">未読</span>
                          )}
                        </div>
                      </Link>
                      <Link href={`/daily-reports/${r.id}`} className="flex-1 min-w-0">
                        <p className="text-xs text-gray-500 truncate">{summary}</p>
                      </Link>
                      <div className="flex items-center gap-2 shrink-0">
                        {r.total_hours && <span className="text-sm text-gray-400">{r.total_hours}</span>}
                        <button onClick={() => toggleExpand(r.id)}
                          className="p-1 rounded hover:bg-gray-200 transition text-gray-400 hover:text-gray-600">
                          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      <div className="px-6 pb-3 bg-gray-50 border-t border-gray-100">
                        {details.length === 0 ? (
                          <p className="text-xs text-gray-400 py-2">業務明細なし</p>
                        ) : !body || body === 'loading' ? (
                          <p className="text-xs text-gray-400 py-2">読み込み中...</p>
                        ) : (
                          <table className="w-full text-xs mt-2">
                            <thead>
                              <tr className="text-gray-400">
                                <th className="text-left pb-1 w-16">時間</th>
                                <th className="text-left pb-1 w-24">業務区分</th>
                                <th className="text-left pb-1 w-28">処理期間</th>
                                <th className="text-left pb-1 w-32">顧客名</th>
                                <th className="text-left pb-1">作業内容</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {body.map((d, i) => (
                                <tr key={i} className="text-gray-600">
                                  <td className="py-1">{d.work_time || ''}</td>
                                  <td className="py-1">{d.task_type || ''}</td>
                                  <td className="py-1 text-gray-400">
                                    {d.subject ? (d.details && d.details !== d.subject ? `${d.subject}～${d.details}` : d.subject) : ''}
                                  </td>
                                  <td className="py-1 truncate max-w-[128px]">{d.client_name || ''}</td>
                                  <td className="py-1 truncate">{d.report_content || ''}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            {hasMore && (
              <div className="border-t border-gray-100 py-3 text-center">
                <button onClick={loadMore} disabled={loadingMore}
                  className="px-6 py-2 border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                  {loadingMore ? '読み込み中...' : `さらに表示（${PAGE}件）`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
