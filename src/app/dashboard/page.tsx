'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/fetchAllRows'
import { yeStatus } from '@/lib/yearEndStatus'
import { bulletinTargets } from '@/lib/bulletinTarget'
import BulletinAttachmentList, { BulletinAttachment } from '@/components/BulletinAttachmentList'
import { staffKey } from '@/lib/staffName'
import { Users, ClipboardList, FileText, Calendar, Plus, AlertCircle, Clock, ListChecks, HardDrive } from 'lucide-react'

const COLOR_MAP: Record<string, { bg: string; text: string }> = {
  '外出':           { bg: '#e57373', text: '#fff' },
  '来客（顧問先）': { bg: '#64b5f6', text: '#fff' },
  '来客（業者）':   { bg: '#4fc3f7', text: '#fff' },
  '所内行事':       { bg: '#ba68c8', text: '#fff' },
  '所内ミーティング': { bg: '#7986cb', text: '#fff' },
  '休み':           { bg: '#ffb74d', text: '#fff' },
  '白':             { bg: '#f5f5f5', text: '#555' },
  '緑':             { bg: '#66bb6a', text: '#fff' },
  'グレー':         { bg: '#90a4ae', text: '#fff' },
}
function scheduleColor(color: string | null): React.CSSProperties {
  const c = COLOR_MAP[color || ''] ?? { bg: '#7986cb', text: '#fff' }
  return { backgroundColor: c.bg, color: c.text }
}

const ROOMS = ['会議室①', '会議室②', 'アクア'] as const
const ROOM_COLOR: Record<string, string> = {
  '会議室①': 'text-violet-700 bg-violet-50',
  '会議室②': 'text-pink-700 bg-pink-50',
  'アクア':   'text-teal-700 bg-teal-50',
}
const DAY_START = 8   // 8:00
const DAY_END   = 19  // 19:00
const DAY_MINS  = (DAY_END - DAY_START) * 60
const HOURS = Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => DAY_START + i)

interface Stats {
  corporateCount: number
  individualCount: number
  todaySchedules: number
  unreadReports: number
}

interface SettleItem {
  client_id: string
  client_code: string
  client_name: string
  fiscal_month: number
  primary_staff: string | null
  sub_staff: string | null
  settle_return_prepared: string | null
}

const MONTHLY_STATUS_OPTIONS = ['要対応', '処理中', 'チェック中', '質問回答待ち', '不足書類待ち', '未対応', 'その他'] as const
type MonthlyStatusOption = typeof MONTHLY_STATUS_OPTIONS[number]

const STATUS_STYLE: Record<string, { bg: string; text: string; dot: string }> = {
  '要対応':       { bg: 'bg-red-100',    text: 'text-red-700',    dot: 'bg-red-500' },
  '処理中':       { bg: 'bg-blue-100',   text: 'text-blue-700',   dot: 'bg-blue-500' },
  'チェック中':   { bg: 'bg-teal-100',   text: 'text-teal-700',   dot: 'bg-teal-500' },
  '質問回答待ち': { bg: 'bg-yellow-100', text: 'text-yellow-700', dot: 'bg-yellow-500' },
  '不足書類待ち': { bg: 'bg-orange-100', text: 'text-orange-700', dot: 'bg-orange-400' },
  '未対応':       { bg: 'bg-gray-100',   text: 'text-gray-600',   dot: 'bg-gray-400' },
  'その他':       { bg: 'bg-purple-100', text: 'text-purple-700', dot: 'bg-purple-400' },
}

interface MonthlyItem {
  progress_id: string | null
  client_id: string
  client_code: string
  client_name: string
  primary_staff: string | null
  sub_staff: string | null
  material_date: string   // 資料預かり日（最も古いもの）
  elapsed_days: number
  months_count: number    // 未処理の月数
  monthly_status: string | null
  is_mikaishuu: boolean   // 未回収フラグ
  mikaishuu_months: number // 未回収の月数
}

interface ReturnItem { client_code: string | null; client_name: string; staff_name: string | null; category: '決算業務' | '年末調整' | '確定申告' }

interface TaxSchedItem {
  id: string
  client_name: string
  matched_client_code: string | null
  tax_type: string | null
  amount: string | null
  installment: string | null
  deadline: string | null
  payment_method: string | null
  send_date: string | null
  payment_date: string | null
  contact_date: string | null
  confirmation: string | null
  imported_at: string | null
  source: string | null
  staff?: string | null
}

// 予定納税一覧の並べ替え。見出しを押した時・読み込んだ時だけ並べ直す（入力中に行が動かないように）
type TaxSortKey = 'client_name' | 'staff' | 'tax_type' | 'amount' | 'deadline' | 'payment_method' | 'send_date' | 'payment_date' | 'contact_date' | 'confirmation'
type TaxSort = { key: TaxSortKey; dir: 'asc' | 'desc' }
const TAX_SORT_STORAGE = 'dashboard_taxSort'
function loadTaxSort(): TaxSort {
  try {
    const v = JSON.parse(localStorage.getItem(TAX_SORT_STORAGE) || 'null')
    if (v && typeof v.key === 'string' && (v.dir === 'asc' || v.dir === 'desc')) return v
  } catch { /* 既定のまま */ }
  return { key: 'client_name', dir: 'asc' }
}
function taxSortOrder(items: TaxSchedItem[], sort: TaxSort): string[] {
  const val = (s: TaxSchedItem): string | number | null => {
    if (sort.key === 'amount') { const n = parseInt(String(s.amount || '').replace(/[^0-9-]/g, ''), 10); return isNaN(n) ? null : n }
    const v = s[sort.key]
    return v == null || v === '' ? null : String(v)
  }
  const sign = sort.dir === 'asc' ? 1 : -1
  return [...items].sort((a, b) => {
    const va = val(a), vb = val(b)
    if (va === null && vb !== null) return 1   // 空欄はいつも下
    if (vb === null && va !== null) return -1
    if (va !== null && vb !== null && va !== vb) {
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'ja')
      if (c !== 0) return c * sign
    }
    return a.client_name.localeCompare(b.client_name, 'ja')
  }).map(s => s.id)
}

// 予定納税の金額がどこから・いつ入ったものか（例：「決算業務 10/27」「シート 7/30」）
const TAX_SOURCE_LABEL: Record<string, string> = { sheet: 'シート', settle: '決算業務', bulk: '一括生成' }
function taxSourceLabel(s: { source: string | null; imported_at: string | null }): string {
  const src = s.source ? TAX_SOURCE_LABEL[s.source] || s.source : ''
  if (!s.imported_at) return src
  const d = new Date(new Date(s.imported_at).getTime() + 9 * 60 * 60 * 1000)
  return `${src} ${d.getUTCMonth() + 1}/${d.getUTCDate()}`.trim()
}

interface DashBulletin {
  id: string
  title: string
  content: string | null
  created_by: string | null
  created_at: string
  post_date: string | null
  read_count: number
  is_read_by_me: boolean
  attachments: BulletinAttachment[]
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats>({ corporateCount: 0, individualCount: 0, todaySchedules: 0, unreadReports: 0 })
  const [bulletins, setBulletins] = useState<DashBulletin[]>([])
  const [activeUsers, setActiveUsers] = useState<{ id: string; name: string; hire_date: string | null }[]>([])
  const [bulletinReads, setBulletinReads] = useState<{ bulletin_id: string; user_id: string; user_name: string | null }[]>([])
  const BULLETIN_EXCLUDE = ['坂倉']
  const [currentUserId, setCurrentUserId] = useState('')
  const [currentUserName, setCurrentUserName] = useState('')
  const [bulletinConfirming, setBulletinConfirming] = useState<string | null>(null)
  const [todayScheduleList, setTodayScheduleList] = useState<{ id: string; title: string; start_datetime: string; end_datetime: string | null; user_name: string; facility: string | null; color: string | null }[]>([])
  const [settleItems, setSettleItems] = useState<SettleItem[]>([])
  // 決算 処理済み（申告書作成日あり）。担当は作成した時点の担当者（記録がなければ今の主担当）
  const [settleDoneStaff, setSettleDoneStaff] = useState<(string | null)[]>([])
  const [monthlyItems, setMonthlyItems] = useState<MonthlyItem[]>([])
  const [loading, setLoading] = useState(true)
  const [progressLoading, setProgressLoading] = useState(true)
  const [storageBytes, setStorageBytes] = useState(0)
  const STORAGE_LIMIT_BYTES = 1 * 1024 * 1024 * 1024 // 1GB（Supabaseフリープラン上限）
  // steps：年末調整の項目ごとの済み（資料配布・資料預り・発送・申告・返却）。年末調整だけ
  interface AnnualRecord { client_code: string | null; client_name: string; staff_name: string | null; unprocessed: boolean; docPending: boolean; steps?: boolean[] }
  const [annualItems, setAnnualItems] = useState<{ yearEnd: AnnualRecord[]; withholding: AnnualRecord[]; taxReturn: AnnualRecord[] }>({ yearEnd: [], withholding: [], taxReturn: [] })
  const [showYearEnd, setShowYearEnd] = useState(false)
  const [showWithholding, setShowWithholding] = useState(false)
  const [showTaxReturn, setShowTaxReturn] = useState(false)
  const [annualExpand, setAnnualExpand] = useState<{ section: 'yearEnd' | 'withholding' | 'taxReturn' | null; filter: 'unprocessed' | 'done' | 'docPending'; staff: string | null }>({ section: null, filter: 'unprocessed', staff: null })
  const [settleFilterStaff, setSettleFilterStaff] = useState<string | null>(null)
  const [monthlyFilterStaff, setMonthlyFilterStaff] = useState<string | null>(null)
  const [settleShowTable, setSettleShowTable] = useState(false)
  const [monthlyShowTable, setMonthlyShowTable] = useState(false)

  const [returnItems, setReturnItems] = useState<ReturnItem[]>([])
  const [returnModalOpen, setReturnModalOpen] = useState(false)
  const [returnModalStaff, setReturnModalStaff] = useState<string | null>(null)

  const [taxSchedules, setTaxSchedules] = useState<TaxSchedItem[]>([])
  const [taxSort, setTaxSort] = useState<TaxSort>({ key: 'client_name', dir: 'asc' })
  const taxSortRef = React.useRef<TaxSort>(taxSort)
  const [taxOrder, setTaxOrder] = useState<string[]>([])
  useEffect(() => { const v = loadTaxSort(); taxSortRef.current = v; setTaxSort(v) }, [])
  function changeTaxSort(key: TaxSortKey) {
    const next: TaxSort = taxSort.key === key ? { key, dir: taxSort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
    taxSortRef.current = next
    setTaxSort(next)
    setTaxOrder(taxSortOrder(taxSchedules, next))
    try { localStorage.setItem(TAX_SORT_STORAGE, JSON.stringify(next)) } catch { /* 無視 */ }
  }
  const [taxSchedYear, setTaxSchedYear] = useState(new Date().getFullYear())
  const [taxSchedMonth, setTaxSchedMonth] = useState(new Date().getMonth() + 1)
  const [taxSchedLoading, setTaxSchedLoading] = useState(false)

  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1
  // 未返却書類に出す年末調整の対象年分（1月20日以降は前年分まで、それより前は前々年分まで）
  const jstToday = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const yearEndReturnMaxYear = jstToday >= `${jstToday.slice(0, 4)}-01-20` ? Number(jstToday.slice(0, 4)) - 1 : Number(jstToday.slice(0, 4)) - 2

  // 決算期限月: 申告期限 = 決算月 + 2 → 決算月 = 当月 - 2
  let settleMonth = currentMonth - 2
  let settleYear = currentYear
  if (settleMonth <= 0) { settleMonth += 12; settleYear -= 1 }

  const currentMonthStr = String(currentMonth)

  useEffect(() => {
    try {
      setShowYearEnd(localStorage.getItem('dash_show_yearend') === 'true')
      setShowWithholding(localStorage.getItem('dash_show_withholding') === 'true')
      setShowTaxReturn(localStorage.getItem('dash_show_taxreturn') === 'true')
    } catch { /* ignore */ }
    loadStats(); loadProgress(); loadTaxSchedules(new Date().getFullYear(), new Date().getMonth() + 1); loadBulletins()
  }, [])

  async function loadStats() {
    const supabase = createClient()
    const today = new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().split('T')[0]

    // ログインユーザーID取得（今日の予定カウントに使用）。getSession() は手元のログイン情報を読むだけで通信しない
    const { data: { session } } = await supabase.auth.getSession()
    const myUserId = session?.user?.id ?? ''

    const [
      { data: activeClients },
      { count: scheduleCount },
      { count: unreadCount },
      { data: reports },
      { data: schedules },
      { data: qAtt },
      { data: cAtt },
    ] = await Promise.all([
      supabase.from('clients').select('entity_type').is('contract_end_date', null),
      // 自分の今日の予定のみカウント
      supabase.from('schedules').select('*', { count: 'exact', head: true })
        .gte('start_datetime', today + 'T00:00:00+09:00')
        .lte('start_datetime', today + 'T23:59:59+09:00')
        .eq('user_id', myUserId),
      // 未読日報は全員分
      supabase.from('daily_reports').select('*', { count: 'exact', head: true }).eq('unread_check', '未チェック'),
      Promise.resolve({ data: [] }),  // 最近の日報は削除
      supabase.from('schedules').select('id, title, start_datetime, end_datetime, user_name, facility, color')
        .gte('start_datetime', today + 'T00:00:00+09:00')
        .lte('start_datetime', today + 'T23:59:59+09:00')
        .in('facility', ['会議室①', '会議室②', 'アクア'])
        .order('start_datetime').limit(50),
      supabase.from('client_question_attachments').select('file_size'),
      supabase.from('client_check_attachments').select('file_size'),
    ])
    const totalStorageBytes = [...(qAtt || []), ...(cAtt || [])].reduce((sum, a) => sum + (a.file_size || 0), 0)
    setStorageBytes(totalStorageBytes)
    const corporateCount = (activeClients || []).filter(c => c.entity_type !== '個人').length
    const individualCount = (activeClients || []).filter(c => c.entity_type === '個人').length
    setStats({ corporateCount, individualCount, todaySchedules: scheduleCount || 0, unreadReports: unreadCount || 0 })
    setTodayScheduleList(schedules || [])
    setLoading(false)
  }

  async function loadBulletins() {
    const supabase = createClient()
    const { data: { session } } = await supabase.auth.getSession()
    const myId = session?.user?.id || ''
    setCurrentUserId(myId)
    const [{ data: bData }, { data: rData }, { data: uData }, { data: aData }, { data: me }] = await Promise.all([
      supabase.from('bulletins').select('*').order('created_at', { ascending: false }),
      supabase.from('bulletin_reads').select('bulletin_id, user_id, user_name'),
      supabase.from('users').select('id, name, hire_date').is('leave_date', null),
      supabase.from('bulletin_attachments').select('id, bulletin_id, file_name, file_path, file_size').order('created_at'),
      myId ? supabase.from('users').select('name').eq('id', myId).maybeSingle() : Promise.resolve({ data: null }),
    ])
    setCurrentUserName(me?.name || '')
    // 坂倉を確認対象から除外
    const filteredUsers = (uData || []).filter((u: { id: string; name: string }) =>
      !BULLETIN_EXCLUDE.some(ex => (u.name || '').includes(ex))
    )
    setActiveUsers(filteredUsers)
    setBulletinReads(rData || [])
    const confirmedIdsByBulletin: Record<string, Set<string>> = {}
    for (const r of (rData || [])) {
      if (!confirmedIdsByBulletin[r.bulletin_id]) confirmedIdsByBulletin[r.bulletin_id] = new Set()
      confirmedIdsByBulletin[r.bulletin_id].add(r.user_id)
    }
    const mapped: DashBulletin[] = (bData || []).map(b => {
      const bReads = (rData || []).filter(r => r.bulletin_id === b.id)
      return {
        id: b.id, title: b.title, content: b.content, created_by: b.created_by, created_at: b.created_at, post_date: b.post_date ?? null,
        read_count: bReads.length,
        is_read_by_me: bReads.some(r => r.user_id === myId),
        attachments: ((aData || []) as BulletinAttachment[]).filter(a => a.bulletin_id === b.id),
      }
    })
    // 全対象ユーザーが確認済みのものはダッシュボードに表示しない（入社日より前の掲示板はその人を対象外）
    setBulletins(mapped.filter(b => {
      const confirmed = confirmedIdsByBulletin[b.id] || new Set()
      return bulletinTargets(filteredUsers, b).some(u => !confirmed.has(u.id))
    }))
  }

  async function confirmBulletin(bulletinId: string) {
    setBulletinConfirming(bulletinId)
    const supabase = createClient()
    await supabase.from('bulletin_reads').upsert({
      bulletin_id: bulletinId,
      user_id: currentUserId,
      user_name: currentUserName,
    }, { onConflict: 'bulletin_id,user_id' })
    await loadBulletins()
    setBulletinConfirming(null)
  }

  async function loadProgress() {
    setProgressLoading(true)
    const supabase = createClient()

    // 必要なデータは最初に全部同時に取り始める（以前は1つ終わるごとに次を取っていて遅かった）。
    // 顧問先は1回だけ取り、担当者・決算未処理・月次未処理のすべてで使い回す
    const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear
    const progressYears = Array.from(new Set([settleYear, currentYear, prevYear]))
    // 月次進捗（RLS 対策で API 経由）は年ごとに1回だけ取る
    const progressByYear: Record<number, Promise<any[]>> = {}
    for (const y of progressYears) {
      progressByYear[y] = fetch(`/api/monthly-progress/list?year=${y}`)
        .then(r => (r.ok ? r.json() : [])).catch(() => [])
    }
    const clientsP = fetchAllRows<{
      id: string; code: string; name: string; primary_staff: string | null; sub_staff: string | null
      fiscal_month: number | null; contract_end_date: string | null; show_in_monthly: boolean | null; report_interval: number | null
    }>(() => supabase.from('clients')
      .select('id, code, name, primary_staff, sub_staff, fiscal_month, contract_end_date, show_in_monthly, report_interval').order('id'))

    // ── 年調・源泉・確定申告（全レコード取得）+ 返却書類未返却 ──
    const annualP = Promise.all([
      supabase.from('year_end_adj_records')
        .select('client_code, client_name, staff_name, status, material_distributed_at, material_received_at, sent_filed_at, returned')
        .eq('year', currentYear),
      supabase.from('withholding_semi_records')
        .select('client_code, client_name, staff_name, status, doc_received_at')
        .eq('year', currentYear),
      supabase.from('tax_return_records')
        .select('client_code, client_name, staff_name, status, doc_received_at')
        .eq('year', currentYear),
      // 決算業務: 申告書作成済み（settle_return_prepared あり）かつ返却未完了
      supabase.from('monthly_progress')
        .select('client_code, client_name, primary_staff, settle_return_docs, settle_return_prepared')
        .eq('year', currentYear)
        .not('settle_return_prepared', 'is', null),
      // 年末調整: returned が false または null。○年分の年末調整は翌年1月20日以降に未返却なら表示する
      // （例：2026年分は2027/1/20以降。それより前は返却期限前のため表示しない）
      supabase.from('year_end_adj_records')
        .select('client_code, client_name, staff_name, returned')
        .lte('year', yearEndReturnMaxYear)
        .or('returned.is.null,returned.eq.false'),
      // 確定申告: doc_returned が false または null かつ未着手以外
      supabase.from('tax_return_records')
        .select('client_code, client_name, staff_name, doc_returned, status')
        .eq('year', currentYear)
        .or('doc_returned.is.null,doc_returned.eq.false')
        .neq('status', '未着手'),
    ])
    const [clientRows, [{ data: yearEndRaw }, { data: withholdingRaw }, { data: taxReturnRaw },
           { data: retMonthly }, { data: retYearEnd }, { data: retTaxReturn }]] = await Promise.all([clientsP, annualP])

    // 主担当・副担当は顧客カルテの値を正とする（月次進捗データ側の控えは顧客カルテで担当を変えても古いまま残ることがあるため）
    const staffById: Record<string, { primary_staff: string | null; sub_staff: string | null }> = {}
    const staffByCode: Record<string, { primary_staff: string | null; sub_staff: string | null }> = {}
    for (const c of clientRows) { staffById[c.id] = c; staffByCode[c.code] = c }

    setAnnualItems({
      yearEnd: (yearEndRaw || []).map(r => ({
        client_code: r.client_code, client_name: r.client_name, staff_name: r.staff_name,
        // 未処理は進捗が「未完了」のもの（年末調整完了・全て完了は処理済み）
        unprocessed: yeStatus(r.status) === '未完了', docPending: !r.material_received_at,
        steps: [!!r.material_distributed_at, !!r.material_received_at, !!r.sent_filed_at, !!r.returned],
      })),
      withholding: (withholdingRaw || []).map(r => ({
        client_code: r.client_code, client_name: r.client_name, staff_name: r.staff_name,
        unprocessed: r.status === '未完了', docPending: !r.doc_received_at,
      })),
      taxReturn: (taxReturnRaw || []).map(r => ({
        client_code: r.client_code, client_name: r.client_name, staff_name: r.staff_name,
        unprocessed: r.status !== '完了' && r.status !== '返却完了', docPending: !r.doc_received_at,
      })),
    })

    // 返却書類未返却
    const allReturnItems: ReturnItem[] = [
      ...(retMonthly || [])
        .filter(p => p.settle_return_docs !== '1')
        .map(p => ({ client_code: p.client_code, client_name: p.client_name, staff_name: staffByCode[p.client_code]?.primary_staff ?? p.primary_staff, category: '決算業務' as const })),
      ...(retYearEnd || [])
        .map(r => ({ client_code: r.client_code, client_name: r.client_name, staff_name: r.staff_name, category: '年末調整' as const })),
      ...(retTaxReturn || [])
        .map(r => ({ client_code: r.client_code, client_name: r.client_name, staff_name: r.staff_name, category: '確定申告' as const })),
    ]
    setReturnItems(allReturnItems)

    // ── 決算未処理 ──
    // 顧問先のうち fiscal_month = settleMonth・契約中の顧客
    const settleClients = clientRows.filter(c => c.fiscal_month === settleMonth && c.contract_end_date == null)

    const settleClientCodes = settleClients.map(c => c.code)

    // 対象顧客の monthly_progress（settleYear）。最初に取り始めたものを待つ
    const settleProgressAll: { client_code: string; settle_return_prepared: string | null; settle_return_prepared_staff?: string | null }[] =
      await progressByYear[settleYear]

    const progressByCode: Record<string, string | null> = {}
    const preparedStaffByCode: Record<string, string | null> = {}
    for (const p of settleProgressAll) {
      if (settleClientCodes.includes(p.client_code)) {
        progressByCode[p.client_code] = p.settle_return_prepared
        preparedStaffByCode[p.client_code] = p.settle_return_prepared_staff ?? null
      }
    }
    setSettleDoneStaff((settleClients || [])
      .filter(c => progressByCode[c.code])
      .map(c => preparedStaffByCode[c.code] || c.primary_staff))

    // monthly_progress が存在しない、またはsettleフィールドが未入力 → 未処理
    const settleResult: SettleItem[] = (settleClients || [])
      .filter(c => !progressByCode[c.code])   // keyがない(レコード未作成)か空文字/nullは未処理
      .map(c => ({
        client_id: c.id,
        client_code: c.code,
        client_name: c.name,
        fiscal_month: settleMonth,  // 上で決算月が settleMonth の顧客だけに絞っている
        primary_staff: c.primary_staff,
        sub_staff: c.sub_staff,
        settle_return_prepared: progressByCode[c.code] ?? null,
      }))

    setSettleItems(settleResult)

    // ── 月次未処理 ──
    // 全年・全月をチェックし「資料収集あり・月次未完成・14日以上経過」を列挙
    const years = Array.from(new Set([currentYear, prevYear]))
    const clientIntervalData = clientRows.filter(c => c.contract_end_date == null && c.show_in_monthly === true)
    const reportIntervalMap: Record<string, number> = {}
    const activeIdByCode: Record<string, string> = {}
    for (const c of clientIntervalData) { reportIntervalMap[c.id] = c.report_interval ?? 1; if (c.code) activeIdByCode[c.code] = c.id }
    // 月次進捗表に出ない顧問先（契約終了日あり・進捗表に表示オフ）は月次未処理・未回収から外す。
    // 顧客IDが空の進捗データは顧客コードで顧問先を探して補う
    const progressRaw = (await Promise.all(years.map(y => progressByYear[y]))).flat()
      .map((p: any) => (p.client_id ? p : { ...p, client_id: (p.client_code && activeIdByCode[p.client_code]) || null }))
      .filter((p: any) => !!p.client_id && p.client_id in reportIntervalMap)

    const todayTime = now.getTime()
    const seen = new Set<string>()
    const unfinished: MonthlyItem[] = []

    for (const p of (progressRaw || [])) {
      const matObj: Record<string, string> = p.monthly_material || {}
      const compObj: Record<string, string> = p.monthly_completion || {}
      for (const monthStr of Object.keys(matObj)) {
        const matDate = matObj[monthStr]
        const compDate = compObj[monthStr]
        const key = `${p.client_id}-${monthStr}`
        if (matDate && !compDate && !seen.has(key)) {
          seen.add(key)
          const elapsed = Math.floor((todayTime - new Date(matDate).getTime()) / 86400000)
          unfinished.push({ progress_id: p.id ?? null, client_id: p.client_id, client_code: p.client_code, client_name: p.client_name, primary_staff: staffById[p.client_id]?.primary_staff ?? p.primary_staff, sub_staff: staffById[p.client_id]?.sub_staff ?? p.sub_staff, material_date: matDate, elapsed_days: elapsed, months_count: 1, monthly_status: p.monthly_status ?? null, is_mikaishuu: false, mikaishuu_months: 0 })
        }
      }
    }

    // client_code でグループ化し、最も経過日数が多い月を代表にする
    const groupMap = new Map<string, MonthlyItem>()
    for (const item of unfinished) {
      const existing = groupMap.get(item.client_code)
      if (!existing) {
        groupMap.set(item.client_code, { ...item, months_count: 1 })
      } else if (item.elapsed_days > existing.elapsed_days) {
        // elapsed_days が大きいものを代表にするが、status/progress_id は同じレコードなので引き継ぐ
        groupMap.set(item.client_code, { ...item, months_count: existing.months_count + 1, monthly_status: existing.monthly_status, progress_id: existing.progress_id })
      } else {
        existing.months_count += 1
      }
    }
    const grouped = Array.from(groupMap.values())
    grouped.sort((a, b) => b.elapsed_days - a.elapsed_days)

    // ── 未回収計算 ──
    // 前月（絶対月数）
    const prevMonthAbs = now.getFullYear() * 12 + now.getMonth() // getMonth()は0始まりなので前月になる
    // 未処理に含まれている client_id のセット
    const unprocessedClientIds = new Set(grouped.map(i => i.client_id))
    // client_id 別に progressRaw をグループ化
    const progressByClient = new Map<string, any[]>()
    for (const p of progressRaw) {
      if (!p.client_id) continue
      if (!progressByClient.has(p.client_id)) progressByClient.set(p.client_id, [])
      progressByClient.get(p.client_id)!.push(p)
    }
    const mikaishuu: MonthlyItem[] = []
    for (const [clientId, records] of progressByClient) {
      if (unprocessedClientIds.has(clientId)) continue // 未処理に含まれていれば未回収対象外
      const reportInterval = reportIntervalMap[clientId] ?? 1
      const firstRec = records[0]
      // 最後に「資料収集あり＋月次完成あり」の月（A）と「資料収集あり」の月（latestMat）を求める
      let latestCompAbs = 0
      let latestMatAbs = 0
      for (const p of records) {
        const year = p.year as number
        const matObj: Record<string, string> = p.monthly_material || {}
        const compObj: Record<string, string> = p.monthly_completion || {}
        for (const mStr of Object.keys(matObj)) {
          if (matObj[mStr]) {
            const abs = year * 12 + parseInt(mStr)
            if (abs > latestMatAbs) latestMatAbs = abs
          }
        }
        for (const mStr of Object.keys(compObj)) {
          if (compObj[mStr] && matObj[mStr]) {
            const abs = year * 12 + parseInt(mStr)
            if (abs > latestCompAbs) latestCompAbs = abs
          }
        }
      }
      if (latestCompAbs === 0) continue // 月次完成実績なし → スキップ
      if (latestMatAbs > latestCompAbs) continue // 資料収集 > 月次完成 → 未処理対象のためスキップ
      const monthDiff = prevMonthAbs - latestCompAbs
      if (monthDiff > reportInterval) {
        mikaishuu.push({
          progress_id: firstRec.id ?? null,
          client_id: firstRec.client_id,
          client_code: firstRec.client_code || '',
          client_name: firstRec.client_name,
          primary_staff: staffById[firstRec.client_id]?.primary_staff ?? firstRec.primary_staff ?? null,
          sub_staff: staffById[firstRec.client_id]?.sub_staff ?? firstRec.sub_staff ?? null,
          material_date: '',
          elapsed_days: monthDiff,
          months_count: 1,
          monthly_status: firstRec.monthly_status ?? null,
          is_mikaishuu: true,
          mikaishuu_months: monthDiff,
        })
      }
    }
    mikaishuu.sort((a, b) => b.mikaishuu_months - a.mikaishuu_months)
    setMonthlyItems([...grouped, ...mikaishuu])
    setProgressLoading(false)
  }

  async function updateMonthlyStatus(clientCode: string, clientId: string, newStatus: string) {
    // ローカル状態を即座に更新
    setMonthlyItems(prev => prev.map(i => i.client_code === clientCode ? { ...i, monthly_status: newStatus || null } : i))
    // client_id（UUID）で同一顧客の全年・全月レコードを一括更新
    const res = await fetch('/api/monthly-progress/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, updates: { monthly_status: newStatus || null } }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      alert('ステータス保存エラー: ' + (body.error || res.status))
    }
  }

  // 担当者別集計
  async function loadTaxSchedules(y: number, m: number) {
    setTaxSchedLoading(true)
    const supabase = createClient()
    const { data } = await supabase
      .from('tax_schedules')
      .select('id, client_name, matched_client_code, tax_type, amount, installment, deadline, payment_method, send_date, payment_date, contact_date, confirmation, imported_at, source')
      .eq('year', y)
      .eq('month', m)
      .order('client_name')
    const items: TaxSchedItem[] = data || []

    // 担当者はclientsテーブルのprimary_staffから引く（tax_schedules自体は担当者を持たない）
    const codes = Array.from(new Set(items.map(s => s.matched_client_code).filter((c): c is string => !!c)))
    if (codes.length > 0) {
      const { data: staffClients } = await supabase.from('clients').select('code, primary_staff').in('code', codes)
      const staffByCode: Record<string, string | null> = {}
      for (const c of staffClients || []) staffByCode[c.code] = c.primary_staff
      for (const item of items) item.staff = item.matched_client_code ? staffByCode[item.matched_client_code] || null : null
    }

    setTaxSchedules(items)
    setTaxOrder(taxSortOrder(items, taxSortRef.current))
    setTaxSchedLoading(false)
  }

  function updateTaxSched(id: string, field: 'confirmation' | 'payment_date' | 'send_date' | 'payment_method' | 'contact_date', value: string) {
    setTaxSchedules(prev => prev.map(s => s.id === id ? { ...s, [field]: value || null } : s))
    fetch('/api/tax-schedules/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, field, value: value || null }),
    })
  }

  function taxSchedNav(delta: number) {
    let m = taxSchedMonth + delta
    let y = taxSchedYear
    if (m < 1) { m = 12; y-- }
    if (m > 12) { m = 1; y++ }
    setTaxSchedYear(y); setTaxSchedMonth(m)
    loadTaxSchedules(y, m)
  }

  function staffSummary(items: { primary_staff: string | null }[]) {
    const map: Record<string, number> = {}
    for (const item of items) {
      const staff = item.primary_staff || '未割当'
      map[staff] = (map[staff] || 0) + 1
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1])
  }

  // 決算：担当者ごとの処理済み・未処理（字体の違いは同一視）。未処理の多い順
  function settleStaffRows() {
    const map = new Map<string, { staff: string; done: number; undone: number }>()
    const row = (name: string | null) => {
      const staff = name || '未割当', k = staffKey(staff) || '未割当'
      if (!map.has(k)) map.set(k, { staff, done: 0, undone: 0 })
      return map.get(k)!
    }
    for (const it of settleItems) row(it.primary_staff).undone++
    for (const st of settleDoneStaff) row(st).done++
    return [...map.values()].sort((a, b) => b.undone - a.undone || b.done - a.done)
  }
  const isSettleStaff = (name: string | null, filter: string) => staffKey(name || '未割当') === staffKey(filter)

  const statCards = [
    { label: '今日の予定（自分）', value: stats.todaySchedules, icon: Calendar, color: 'text-purple-600', bg: 'bg-purple-50', href: '/schedules' },
  ]

  // 期日超過：担当者別集計
  const overdueSettle = now.getDate() >= 20 ? settleItems : []
  const overdueMonthly = monthlyItems.filter(i => i.elapsed_days >= 14)
  const staffOverdueMap: Record<string, { settle: number; monthly: number }> = {}
  for (const item of overdueSettle) {
    const s = item.primary_staff || '未割当'
    if (!staffOverdueMap[s]) staffOverdueMap[s] = { settle: 0, monthly: 0 }
    staffOverdueMap[s].settle++
  }
  for (const item of overdueMonthly) {
    const s = item.primary_staff || '未割当'
    if (!staffOverdueMap[s]) staffOverdueMap[s] = { settle: 0, monthly: 0 }
    staffOverdueMap[s].monthly++
  }
  const staffOverdueList = Object.entries(staffOverdueMap).sort((a, b) => (b[1].settle + b[1].monthly) - (a[1].settle + a[1].monthly))

  const storagePercent = Math.min(100, Math.round((storageBytes / STORAGE_LIMIT_BYTES) * 100))
  const storageMB = (storageBytes / (1024 * 1024)).toFixed(0)
  const storageBarColor = storagePercent >= 80 ? 'bg-red-500' : storagePercent >= 60 ? 'bg-yellow-400' : 'bg-green-400'
  const storageBgColor = storagePercent >= 80 ? 'bg-red-50 border-red-300' : storagePercent >= 60 ? 'bg-yellow-50 border-yellow-300' : 'bg-gray-50 border-gray-200'
  const storageTextColor = storagePercent >= 80 ? 'text-red-700' : storagePercent >= 60 ? 'text-yellow-700' : 'text-gray-600'

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold text-gray-800 mb-6">ダッシュボード</h1>

      {/* ストレージ使用量 */}
      {!loading && (
        <div className={`mb-6 border rounded-xl p-4 ${storageBgColor}`}>
          <div className="flex items-center justify-between mb-2">
            <div className={`flex items-center gap-2 text-sm font-medium ${storageTextColor}`}>
              <HardDrive size={15} />
              ストレージ使用量
              {storagePercent >= 60 && (
                <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${storagePercent >= 80 ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}`}>
                  {storagePercent >= 80 ? '⚠ 残り少ない' : '⚠ 60%超過'}
                </span>
              )}
            </div>
            <span className={`text-sm font-bold ${storageTextColor}`}>{storageMB} MB / 1,024 MB（{storagePercent}%）</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-2.5">
            <div className={`h-2.5 rounded-full transition-all ${storageBarColor}`} style={{ width: `${storagePercent}%` }} />
          </div>
          {storagePercent >= 60 && (
            <p className={`text-xs mt-2 ${storageTextColor}`}>
              {storagePercent >= 80
                ? '容量が80%を超えました。Supabase Proプランへのアップグレードを検討してください。'
                : '容量が60%を超えました。引き続き使用量にご注意ください。'}
            </p>
          )}
        </div>
      )}

      {/* 統計カード */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Link href="/clients" className="bg-blue-50 rounded-xl p-5 hover:opacity-90 transition">
          <div className="text-base font-bold text-blue-700 mb-3">顧客数</div>
          {loading ? (
            <div className="text-3xl font-bold text-gray-800">-</div>
          ) : (
            <div className="space-y-0.5">
              <div className="text-xl font-bold text-gray-800">法人 <span className="text-2xl">{stats.corporateCount}</span>社</div>
              <div className="text-xl font-bold text-gray-800">個人 <span className="text-2xl">{stats.individualCount}</span>人</div>
            </div>
          )}
        </Link>
        {statCards.map(({ value, icon: Icon, color, bg, href }) => (
          <Link key="today" href={href} className={`${bg} rounded-xl p-5 hover:opacity-90 transition`}>
            <div className="text-base font-bold text-purple-700 mb-3">今日の予定</div>
            <div className="text-3xl font-bold text-gray-800">{loading ? '-' : value}</div>
          </Link>
        ))}
        {/* 返却書類カード */}
        <button
          onClick={() => { setReturnModalStaff(null); setReturnModalOpen(true) }}
          className="bg-orange-50 rounded-xl p-5 hover:opacity-90 transition text-left"
        >
          <div className="text-base font-bold text-orange-600 mb-3">未返却書類</div>
          {progressLoading ? (
            <div className="text-3xl font-bold text-gray-800">-</div>
          ) : returnItems.length === 0 ? (
            <div className="text-lg font-bold text-green-600 py-1">✓ 完了</div>
          ) : (
            <div className="text-3xl font-bold text-orange-600">{returnItems.length}</div>
          )}
        </button>
        {/* 期日超過カード */}
        <Link href="/monthly" className="bg-red-50 rounded-xl p-5 hover:opacity-90 transition">
          <div className="text-base font-bold text-red-600 mb-3">期日超過</div>
          {progressLoading ? (
            <div className="text-3xl font-bold text-gray-800">-</div>
          ) : overdueSettle.length === 0 && overdueMonthly.length === 0 ? (
            <div className="text-lg font-bold text-green-600 py-1">✓ 超過なし</div>
          ) : (
            <div className="space-y-1">
              <div className="text-xl font-bold text-red-700">
                決算 <span className="text-2xl">{overdueSettle.length}</span>件
              </div>
              <div className="text-xl font-bold text-red-700">
                月次 <span className="text-2xl">{overdueMonthly.length}</span>件
              </div>
            </div>
          )}
        </Link>
      </div>


      {/* 年調・源泉 進捗パネル */}
      {(() => {
        function AnnualPanel({ sectionKey, label, accentBg, accentBorder, accentText, accentBadge, show, onToggle }:
          { sectionKey: 'yearEnd' | 'withholding' | 'taxReturn'; label: string; accentBg: string; accentBorder: string; accentText: string; accentBadge: string; show: boolean; onToggle: (v: boolean) => void }) {
          const records = annualItems[sectionKey]
          const unprocessedList = records.filter(r => r.unprocessed)
          const docPendingList  = records.filter(r => r.docPending)
          // 処理済みの件数・項目ごとの進捗は年末調整だけ
          const withDone = sectionKey === 'yearEnd'
          const doneList = records.filter(r => !r.unprocessed)

          // 担当者別集計
          function byStaff(list: AnnualRecord[]) {
            const m: Record<string, AnnualRecord[]> = {}
            for (const r of list) { const s = r.staff_name || '未割当'; (m[s] = m[s] || []).push(r) }
            return Object.entries(m).sort((a, b) => b[1].length - a[1].length)
          }

          const isExpanded = annualExpand.section === sectionKey
          const expandFilter = annualExpand.filter
          const expandStaff = annualExpand.staff
          const activeList = expandFilter === 'unprocessed' ? unprocessedList : expandFilter === 'done' ? doneList : docPendingList
          const displayList = activeList.filter(r => !expandStaff || (r.staff_name || '未割当') === expandStaff)

          // 担当者を選んでいればその人の分、なければ全員分の項目ごとの進捗
          const stepBase = records.filter(r => !(isExpanded && expandStaff) || (r.staff_name || '未割当') === expandStaff)
          const STEP_LABELS = ['資料配布', '資料預り', '発送・申告', '返却']
          // 担当者の一覧：年末調整は処理済みだけの人も出す（未処理の多い順）
          const staffRows = withDone
            ? byStaff(records).map(([st, all]) => [st, all.filter(r => r.unprocessed)] as [string, AnnualRecord[]])
                .sort((a, b) => b[1].length - a[1].length)
            : byStaff(unprocessedList)

          function toggle(filter: 'unprocessed' | 'done' | 'docPending', staff: string | null) {
            const same = isExpanded && expandFilter === filter && expandStaff === staff
            setAnnualExpand(same ? { section: null, filter, staff: null } : { section: sectionKey, filter, staff })
          }

          return (
            <div className="bg-white rounded-xl shadow overflow-hidden">
              {/* ヘッダー */}
              <div className={`${accentBg} ${accentBorder} border-b px-5 py-3 flex items-center justify-between`}>
                <div className="flex items-center gap-3">
                  <ListChecks size={16} className={accentText} />
                  <span className={`font-bold text-sm ${accentText}`}>{label}</span>
                  <span className="text-xs text-gray-500">{currentYear}年</span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <span className="text-xs text-gray-500">ダッシュボードに表示</span>
                  <input type="checkbox" checked={show} onChange={e => {
                    onToggle(e.target.checked)
                    const lsKey = sectionKey === 'yearEnd' ? 'dash_show_yearend' : sectionKey === 'withholding' ? 'dash_show_withholding' : 'dash_show_taxreturn'
                    try { localStorage.setItem(lsKey, String(e.target.checked)) } catch { /* ignore */ }
                  }} className="w-4 h-4 rounded accent-blue-600" />
                </label>
              </div>

              {!show ? (
                <div className="text-center py-4 text-xs text-gray-400">チェックをオンにするとダッシュボードに表示されます</div>
              ) : progressLoading ? (
                <div className="text-center py-6 text-sm text-gray-400">読み込み中...</div>
              ) : records.length === 0 ? (
                <div className="text-center py-6 text-sm text-green-600 font-medium">✓ 登録レコードなし</div>
              ) : (
                <>
                  {/* カウントバナー */}
                  <div className={`grid ${withDone ? 'grid-cols-3' : 'grid-cols-2'} divide-x border-b`}>
                    <button onClick={() => toggle('unprocessed', null)}
                      className={`px-5 py-3 text-left hover:bg-gray-50 transition ${isExpanded && expandFilter === 'unprocessed' && !expandStaff ? 'bg-orange-50' : ''}`}>
                      <div className={`text-xl font-bold ${unprocessedList.length > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                        {unprocessedList.length}件
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">未処理</div>
                    </button>
                    {withDone && (
                      <button onClick={() => toggle('done', null)}
                        className={`px-5 py-3 text-left hover:bg-gray-50 transition ${isExpanded && expandFilter === 'done' && !expandStaff ? 'bg-green-50' : ''}`}>
                        <div className="text-xl font-bold text-green-600">{doneList.length}件</div>
                        <div className="text-xs text-gray-500 mt-0.5">処理済み</div>
                      </button>
                    )}
                    <button onClick={() => toggle('docPending', null)}
                      className={`px-5 py-3 text-left hover:bg-gray-50 transition ${isExpanded && expandFilter === 'docPending' && !expandStaff ? 'bg-yellow-50' : ''}`}>
                      <div className={`text-xl font-bold ${docPendingList.length > 0 ? 'text-yellow-600' : 'text-green-600'}`}>
                        {docPendingList.length}件
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">書類未達</div>
                    </button>
                  </div>

                  {/* 項目ごとの進捗（年末調整） */}
                  {withDone && (
                    <div className="px-5 py-3 border-b space-y-1.5">
                      <div className="text-xs text-gray-500">項目ごとの進捗{isExpanded && expandStaff ? `（${expandStaff}）` : '（全員）'}</div>
                      {STEP_LABELS.map((lb, i) => {
                        const n = stepBase.filter(r => r.steps?.[i]).length
                        const pct = stepBase.length ? Math.round(n / stepBase.length * 100) : 0
                        return (
                          <div key={lb} className="flex items-center gap-2 text-xs">
                            <span className="w-16 shrink-0 text-gray-600">{lb}</span>
                            <div className="flex-1 h-2.5 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="w-20 shrink-0 text-right text-gray-600 tabular-nums">{n}/{stepBase.length}（{pct}%）</span>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* 担当者別リスト */}
                  <div className="divide-y divide-gray-50">
                    {staffRows.map(([staff, items]) => {
                      const docCnt = docPendingList.filter(r => (r.staff_name || '未割当') === staff).length
                      const doneCnt = withDone ? doneList.filter(r => (r.staff_name || '未割当') === staff).length : 0
                      const activeRow = isExpanded && expandStaff === staff
                      return (
                        <button key={staff} onClick={() => toggle('unprocessed', staff)}
                          className={`w-full flex items-center justify-between px-5 py-2.5 text-left transition ${activeRow ? 'bg-orange-50' : 'hover:bg-gray-50'}`}>
                          <span className={`text-sm font-semibold ${activeRow ? 'text-orange-700' : 'text-gray-800'}`}>{staff}</span>
                          <div className="flex items-center gap-3 text-xs">
                            {(items.length > 0 || !withDone) && (
                              <button onClick={e => { e.stopPropagation(); toggle('unprocessed', staff) }}
                                className="text-orange-600 font-bold hover:underline">
                                未処理 {items.length}件
                              </button>
                            )}
                            {doneCnt > 0 && (
                              <button onClick={e => { e.stopPropagation(); toggle('done', staff) }}
                                className="text-green-600 font-bold hover:underline">
                                処理済み {doneCnt}件
                              </button>
                            )}
                            {docCnt > 0 && (
                              <button onClick={e => { e.stopPropagation(); toggle('docPending', staff) }}
                                className="text-yellow-600 font-bold hover:underline">
                                書類未達 {docCnt}件
                              </button>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>

                  {/* 展開リスト */}
                  {isExpanded && (
                    <div className="border-t">
                      <div className={`px-5 py-2 flex items-center justify-between text-xs font-medium ${expandFilter === 'unprocessed' ? 'bg-orange-50 text-orange-700' : expandFilter === 'done' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'}`}>
                        <span>{expandFilter === 'unprocessed' ? '未処理' : expandFilter === 'done' ? '処理済み' : '書類未達'}{expandStaff ? `（${expandStaff}）` : '（全員）'} {displayList.length}件</span>
                        <Link href={sectionKey === 'taxReturn' ? '/tax-return' : '/annual-tasks'} className={`${accentText} hover:underline`}>進捗ページへ →</Link>
                      </div>
                      <table className="w-full text-xs">
                        <thead className="bg-gray-50 text-gray-500 border-b">
                          <tr>
                            <th className="px-4 py-1.5 text-left w-20">顧客CD</th>
                            <th className="px-4 py-1.5 text-left">顧客名</th>
                            <th className="px-4 py-1.5 text-left w-20">担当者</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {displayList.map((r, i) => {
                            // 顧問先をクリックすると、進捗ページでその顧問先の入力画面を開く
                            const base = sectionKey === 'taxReturn' ? '/tax-return?' : `/annual-tasks?tab=${sectionKey}&`
                            const href = r.client_code ? `${base}year=${currentYear}&open=${encodeURIComponent(r.client_code)}` : null
                            return (
                            <tr key={i} className="hover:bg-gray-50">
                              <td className="px-4 py-1.5 font-mono text-gray-400">{r.client_code || '—'}</td>
                              <td className="px-4 py-1.5 font-medium text-gray-800">
                                {href ? <Link href={href} className="hover:underline hover:text-blue-600">{r.client_name}</Link> : r.client_name}
                              </td>
                              <td className="px-4 py-1.5 text-gray-500">{r.staff_name || '—'}</td>
                            </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )
        }

        return (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-6">
            <AnnualPanel sectionKey="yearEnd" label="年末調整（1月）" show={showYearEnd} onToggle={setShowYearEnd}
              accentBg="bg-amber-50" accentBorder="border-amber-200" accentText="text-amber-700" accentBadge="bg-amber-100" />
            <AnnualPanel sectionKey="withholding" label="源泉納期の特例（7月）" show={showWithholding} onToggle={setShowWithholding}
              accentBg="bg-teal-50" accentBorder="border-teal-200" accentText="text-teal-700" accentBadge="bg-teal-100" />
            <AnnualPanel sectionKey="taxReturn" label="確定申告" show={showTaxReturn} onToggle={setShowTaxReturn}
              accentBg="bg-blue-50" accentBorder="border-blue-200" accentText="text-blue-700" accentBadge="bg-blue-100" />
          </div>
        )
      })()}

      {/* 返却書類モーダル */}
      {returnModalOpen && (() => {
        const CATS = ['決算業務', '年末調整', '確定申告'] as const
        const CAT_COLOR: Record<string, string> = {
          '決算業務': 'text-purple-700 bg-purple-50',
          '年末調整': 'text-amber-700 bg-amber-50',
          '確定申告': 'text-blue-700 bg-blue-50',
        }
        // 担当者別集計
        const staffMap: Record<string, ReturnItem[]> = {}
        for (const item of returnItems) {
          const s = item.staff_name || '未割当'
          if (!staffMap[s]) staffMap[s] = []
          staffMap[s].push(item)
        }
        const staffList = Object.entries(staffMap).sort((a, b) => b[1].length - a[1].length)

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
            onClick={e => { if (e.target === e.currentTarget) { setReturnModalOpen(false); setReturnModalStaff(null) } }}
          >
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">
              {/* ヘッダー */}
              <div className="flex items-center justify-between px-5 py-4 bg-orange-50 border-b border-orange-100">
                <div className="flex items-center gap-2">
                  {returnModalStaff && (
                    <button onClick={() => setReturnModalStaff(null)} className="text-orange-500 hover:text-orange-700 mr-1">←</button>
                  )}
                  <FileText size={16} className="text-orange-600" />
                  <span className="font-bold text-orange-700">
                    {returnModalStaff ? returnModalStaff : '返却書類 未返却'}
                  </span>
                  <span className="text-sm text-orange-500 font-medium">
                    {returnModalStaff
                      ? `${(staffMap[returnModalStaff] || []).length}件`
                      : `合計 ${returnItems.length}件`}
                  </span>
                </div>
                <button onClick={() => { setReturnModalOpen(false); setReturnModalStaff(null) }} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
              </div>

              <div className="overflow-y-auto max-h-[60vh]">
                {returnItems.length === 0 ? (
                  <div className="text-center py-10 text-green-600 font-medium">✓ 未返却なし</div>
                ) : returnModalStaff ? (
                  /* 顧問先一覧 */
                  <div className="divide-y divide-gray-100">
                    {CATS.map(cat => {
                      const items = (staffMap[returnModalStaff] || []).filter(r => r.category === cat)
                      if (items.length === 0) return null
                      return (
                        <div key={cat} className="px-5 py-3">
                          <div className={`inline-block text-xs font-semibold px-2 py-0.5 rounded mb-2 ${CAT_COLOR[cat]}`}>{cat}</div>
                          <div className="flex flex-wrap gap-1.5">
                            {items.map((item, i) => (
                              <span key={i} className="text-sm bg-gray-50 border border-gray-200 rounded px-2.5 py-1 text-gray-700">
                                {item.client_code && <span className="text-gray-400 text-xs mr-1">{item.client_code}</span>}
                                {item.client_name}
                              </span>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  /* 担当者一覧 */
                  <div className="divide-y divide-gray-100">
                    {staffList.map(([staff, items]) => (
                      <button
                        key={staff}
                        onClick={() => setReturnModalStaff(staff)}
                        className="w-full flex items-center justify-between px-5 py-3 hover:bg-orange-50 transition text-left"
                      >
                        <span className="font-medium text-gray-800">{staff}</span>
                        <div className="flex items-center gap-2">
                          {CATS.map(cat => {
                            const cnt = items.filter(r => r.category === cat).length
                            if (cnt === 0) return null
                            return (
                              <span key={cat} className={`text-xs px-1.5 py-0.5 rounded font-medium ${CAT_COLOR[cat]}`}>
                                {cat} {cnt}
                              </span>
                            )
                          })}
                          <span className="text-orange-600 font-bold text-sm ml-1">{items.length}件 →</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })()}

      {/* 掲示板 */}
      {bulletins.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-base">📋</span>
              <h2 className="font-bold text-gray-700">掲示板</h2>
              <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">{bulletins.length}件 確認待ち</span>
            </div>
            <a href="/bulletins" className="text-xs text-blue-600 hover:underline">過去の掲示板</a>
          </div>
          <div className="space-y-3">
            {bulletins.map(b => (
              <div key={b.id} className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="font-bold text-gray-800">{b.title}</span>
                      <span className="text-xs text-gray-400">
                        {b.created_by} · {new Date(b.post_date || b.created_at).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' })}
                      </span>
                      {b.is_read_by_me && (
                        <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full">自分は確認済み</span>
                      )}
                    </div>
                    {b.content && (
                      <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed mb-2">{b.content}</p>
                    )}
                    {b.attachments.length > 0 && <div className="mb-2 -mt-1"><BulletinAttachmentList attachments={b.attachments} /></div>}
                    {(() => {
                      const targets = bulletinTargets(activeUsers, b)
                      const total = targets.length
                      const unconf = targets.filter(u => !bulletinReads.some(r => r.bulletin_id === b.id && r.user_id === u.id))
                      const confirmedCount = total - unconf.length
                      return (
                        <>
                          <div className="flex items-center gap-2">
                            <div className="flex-1 bg-amber-100 rounded-full h-1.5 max-w-[160px]">
                              <div className="bg-amber-400 h-full rounded-full transition-all"
                                style={{ width: `${total > 0 ? (confirmedCount / total) * 100 : 0}%` }} />
                            </div>
                            <span className="text-xs text-gray-500">{confirmedCount}/{total}名確認済み</span>
                          </div>
                          {unconf.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <span className="text-[10px] text-red-500 font-medium">未確認:</span>
                              {unconf.map(u => (
                                <span key={u.id} className="text-[10px] bg-red-50 text-red-600 border border-red-200 px-1.5 py-0.5 rounded-full">{u.name}</span>
                              ))}
                            </div>
                          )}
                        </>
                      )
                    })()}
                  </div>
                  {!b.is_read_by_me ? (
                    <button
                      onClick={() => confirmBulletin(b.id)}
                      disabled={bulletinConfirming === b.id}
                      className="shrink-0 px-3 py-1.5 text-xs bg-amber-500 hover:bg-amber-600 text-white font-medium rounded-lg transition disabled:opacity-50">
                      {bulletinConfirming === b.id ? '...' : '確認済み'}
                    </button>
                  ) : (
                    <span className="shrink-0 px-2 py-1 text-xs bg-green-100 text-green-600 rounded-lg">✓ 確認済み</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 会議室・アクア タイムライン（全幅） */}
      <div className="bg-white rounded-xl shadow p-5 mb-6">
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2">
            <Clock size={16} className="text-gray-400" />
            <h2 className="font-bold text-gray-700">今日の会議室・アクア利用状況</h2>
            <span className="text-xs text-gray-400">{now.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}</span>
          </div>
          <Link href="/schedules?view=日間" className="text-xs text-blue-600 hover:underline">すべて表示</Link>
        </div>

        {loading ? (
          <p className="text-sm text-gray-400 text-center py-6">読み込み中...</p>
        ) : (
          <div className="overflow-x-auto">
            <div style={{ minWidth: '600px' }}>
              {/* 時間軸ヘッダー */}
              <div className="flex mb-1">
                <div className="w-24 shrink-0" />
                <div className="flex-1 relative h-5">
                  {HOURS.map(h => (
                    <span key={h}
                      style={{ left: `${((h - DAY_START) / (DAY_END - DAY_START)) * 100}%` }}
                      className="absolute text-[10px] text-gray-400 -translate-x-1/2 select-none">
                      {h}:00
                    </span>
                  ))}
                </div>
              </div>

              {/* 部屋ごとの行 */}
              {ROOMS.map(room => {
                const roomScheds = todayScheduleList.filter(s => s.facility === room)
                return (
                  <div key={room} className="flex items-center mb-2 gap-2">
                    <div className={`w-24 shrink-0 text-xs font-semibold px-2 py-1 rounded text-center ${ROOM_COLOR[room]}`}>
                      {room}
                    </div>
                    <div className="flex-1 relative h-9 bg-gray-50 rounded border border-gray-100">
                      {/* 時間線 */}
                      {HOURS.map(h => (
                        <div key={h}
                          style={{ left: `${((h - DAY_START) / (DAY_END - DAY_START)) * 100}%` }}
                          className="absolute top-0 bottom-0 border-l border-gray-200 pointer-events-none" />
                      ))}
                      {/* 現在時刻線 */}
                      {(() => {
                        const nowMin = now.getHours() * 60 + now.getMinutes()
                        const pct = ((nowMin - DAY_START * 60) / DAY_MINS) * 100
                        if (pct < 0 || pct > 100) return null
                        return (
                          <div style={{ left: `${pct}%` }}
                            className="absolute top-0 bottom-0 w-0.5 bg-red-400 z-10 pointer-events-none" />
                        )
                      })()}
                      {/* スケジュールブロック */}
                      {roomScheds.map(s => {
                        const startDt = new Date(s.start_datetime)
                        const endDt   = s.end_datetime ? new Date(s.end_datetime) : new Date(startDt.getTime() + 60 * 60000)
                        const startMin = startDt.getHours() * 60 + startDt.getMinutes()
                        const endMin   = endDt.getHours()   * 60 + endDt.getMinutes()
                        const left  = Math.max(0, ((startMin - DAY_START * 60) / DAY_MINS) * 100)
                        const right = Math.min(100, ((endMin   - DAY_START * 60) / DAY_MINS) * 100)
                        const width = Math.max(1, right - left)
                        const timeLabel = `${startDt.getHours()}:${String(startDt.getMinutes()).padStart(2,'0')}〜${endDt.getHours()}:${String(endDt.getMinutes()).padStart(2,'0')}`
                        return (
                          <Link key={s.id}
                            href={`/schedules/${s.id}`}
                            style={{ left: `${left}%`, width: `${width}%`, ...scheduleColor(s.color) }}
                            className="absolute top-0.5 bottom-0.5 rounded px-1.5 flex items-center overflow-hidden hover:opacity-85 transition z-20"
                            title={`${timeLabel} ${s.title}（${s.user_name}）`}>
                            <span className="text-[10px] font-medium truncate leading-tight">
                              {s.title}
                              {s.user_name && <span className="opacity-80">・{s.user_name}</span>}
                            </span>
                          </Link>
                        )
                      })}
                      {roomScheds.length === 0 && (
                        <span className="absolute inset-0 flex items-center justify-center text-[10px] text-gray-300 select-none">
                          空き
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}

              {/* 現在時刻ラベル */}
              {(() => {
                const nowMin = now.getHours() * 60 + now.getMinutes()
                const pct = ((nowMin - DAY_START * 60) / DAY_MINS) * 100
                if (pct < 0 || pct > 100) return null
                return (
                  <div className="flex">
                    <div className="w-24 shrink-0" />
                    <div className="flex-1 relative h-4">
                      <span style={{ left: `${pct}%` }}
                        className="absolute -translate-x-1/2 text-[10px] text-red-400 font-medium">
                        {now.getHours()}:{String(now.getMinutes()).padStart(2,'0')}
                      </span>
                    </div>
                  </div>
                )
              })()}
            </div>
          </div>
        )}
      </div>

      {/* クイックアクション */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
        {[
          { href: '/clients/new', label: '顧客を追加', icon: Users, color: 'text-blue-600' },
          { href: '/monthly', label: '月次進捗を入力', icon: ClipboardList, color: 'text-indigo-600' },
          { href: '/daily-reports/new', label: '日報を書く', icon: FileText, color: 'text-green-600' },
          { href: '/schedules/new', label: '予定を追加', icon: Calendar, color: 'text-purple-600' },
        ].map(({ href, label, icon: Icon, color }) => (
          <Link key={href} href={href} className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-4 py-3 hover:bg-gray-50 transition">
            <Plus size={14} className="text-gray-400" />
            <Icon className={color} size={16} />
            <span className="text-sm font-medium text-gray-700">{label}</span>
          </Link>
        ))}
      </div>

      {/* ===== 毎月の進捗 ===== */}
      <div className="mb-2 flex items-center gap-2">
        <AlertCircle size={18} className="text-orange-500" />
        <h2 className="text-lg font-bold text-gray-800">
          毎月の進捗（{currentYear}年{currentMonth}月）
        </h2>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">

        {/* 決算 未処理 */}
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <div className={`border-b px-5 py-3 flex items-center justify-between ${now.getDate() >= 20 ? 'bg-red-50 border-red-200' : 'bg-orange-50 border-orange-100'}`}>
            <div>
              <span className={`font-bold text-sm ${now.getDate() >= 20 ? 'text-red-700' : 'text-orange-700'}`}>決算 未処理</span>
              <span className="ml-2 text-xs text-gray-500">{settleMonth}月決算 → {currentMonth}月申告期限 / 申告書未作成</span>
              {now.getDate() >= 20 && (
                <span className="ml-2 text-xs font-bold text-red-600">⚠ 20日を過ぎています</span>
              )}
            </div>
            <span className={`text-xs font-bold rounded-full px-2 py-0.5 ${now.getDate() >= 20 ? 'text-red-700 bg-red-100' : 'text-orange-600 bg-orange-100'}`}>
              {progressLoading ? '...' : `処理済み ${settleDoneStaff.length}件／未処理 ${settleItems.length}件`}
            </span>
          </div>

          {/* 担当者バッジ（クリックで顧客一覧表示） */}
          {progressLoading ? (
            <div className="text-center py-8 text-sm text-gray-400">読み込み中...</div>
          ) : settleItems.length === 0 && settleDoneStaff.length === 0 ? (
            <div className="text-center py-8 text-sm text-gray-400">対象の顧問先はありません</div>
          ) : (
            <>
              <div className="divide-y divide-gray-50">
                {settleStaffRows().map(({ staff, done, undone: total }) => {
                  const overdue = now.getDate() >= 20 ? total : 0
                  const active = settleShowTable && settleFilterStaff === staff
                  return (
                    <button key={staff} onClick={() => { setSettleFilterStaff(staff); setSettleShowTable(true) }}
                      className={`w-full flex items-center justify-between px-5 py-3 text-left transition ${active ? 'bg-orange-50' : 'hover:bg-gray-50'}`}>
                      <span className={`text-base font-semibold ${active ? 'text-orange-700' : 'text-gray-800'}`}>{staff}</span>
                      <div className="flex items-center gap-3 text-sm">
                        <span className="text-gray-500">処理済み <span className="font-bold text-green-700">{done}</span>件</span>
                        <span className="text-gray-500">未処理 <span className={`font-bold ${total > 0 ? 'text-gray-800' : 'text-gray-400'}`}>{total}</span>件</span>
                        {total === 0 && <span className="text-green-600 text-xs font-bold">✓ 完了</span>}
                        {overdue > 0 && (
                          <span className="text-red-500 font-bold">期日超過 {overdue}件</span>
                        )}
                        {active && <span className="text-orange-400 text-xs">▶</span>}
                      </div>
                    </button>
                  )
                })}
                <div className="flex items-center gap-2 px-5 py-2 bg-gray-50">
                  <button
                    onClick={() => { setSettleFilterStaff(null); setSettleShowTable(true) }}
                    className={`text-sm px-3 py-1 rounded font-medium border transition ${
                      settleShowTable && !settleFilterStaff
                        ? 'bg-gray-600 border-gray-600 text-white'
                        : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-100'
                    }`}>
                    全社表示
                  </button>
                  {settleShowTable && (
                    <button onClick={() => { setSettleShowTable(false); setSettleFilterStaff(null) }}
                      className="text-sm text-gray-400 hover:text-gray-600 ml-auto">
                      ✕ 閉じる
                    </button>
                  )}
                </div>
              </div>

              {settleShowTable && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500 border-b border-gray-100">
                      <tr>
                        <th className="px-4 py-2 text-left">顧客名</th>
                        <th className="px-3 py-2 text-left w-20">主担当</th>
                        <th className="px-3 py-2 text-center w-20">ステータス</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {settleItems.filter(item => !settleFilterStaff || isSettleStaff(item.primary_staff, settleFilterStaff)).map(item => {
                        const overDeadline = now.getDate() >= 20
                        return (
                          <tr key={item.client_id} className={overDeadline ? 'bg-red-50 hover:bg-red-100' : 'hover:bg-gray-50'}>
                            <td className="px-4 py-2.5">
                              <Link href={`/monthly?tab=決算業務&highlight=${item.client_id}`}
                                className={`font-medium hover:underline ${overDeadline ? 'text-red-700' : 'text-gray-800 hover:text-blue-600'}`}>
                                {item.client_name}
                              </Link>
                              <span className="ml-2 text-xs text-gray-400 font-mono">{item.client_code}</span>
                            </td>
                            <td className={`px-3 py-2.5 text-xs ${overDeadline ? 'text-red-600 font-medium' : 'text-gray-600'}`}>
                              {item.primary_staff || '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {overDeadline ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold bg-red-500 text-white px-2 py-0.5 rounded-full">
                                  <span className="w-1.5 h-1.5 rounded-full bg-white inline-block"></span>期限超過
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-medium bg-orange-50 text-orange-600 px-2 py-0.5 rounded-full">
                                  <span className="w-1.5 h-1.5 rounded-full bg-orange-400 inline-block"></span>未処理
                                </span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                      {settleFilterStaff && !settleItems.some(item => isSettleStaff(item.primary_staff, settleFilterStaff)) && (
                        <tr><td colSpan={3} className="px-4 py-6 text-center text-sm text-green-600">✓ {settleFilterStaff} さんの未処理はありません</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {/* 月次 未処理 */}
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <div className="bg-yellow-50 border-b border-yellow-100 px-5 py-3 flex items-center justify-between">
            <div>
              <span className="font-bold text-yellow-700 text-sm">月次 未処理</span>
              <span className="ml-2 text-xs text-gray-500">資料収集済み・月次未完成</span>
            </div>
            {progressLoading ? (
              <span className="text-xs text-gray-400">...</span>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-yellow-600 bg-yellow-100 rounded-full px-2 py-0.5">
                  未処理 {monthlyItems.filter(i => !i.is_mikaishuu).length}件
                </span>
                {monthlyItems.filter(i => !i.is_mikaishuu && i.elapsed_days >= 14).length > 0 && (
                  <span className="text-xs font-bold text-red-600 bg-red-50 rounded-full px-2 py-0.5">
                    期日超過 {monthlyItems.filter(i => !i.is_mikaishuu && i.elapsed_days >= 14).length}件
                  </span>
                )}
                {monthlyItems.filter(i => i.is_mikaishuu).length > 0 && (
                  <span className="text-xs font-bold text-purple-600 bg-purple-50 rounded-full px-2 py-0.5">
                    未回収 {monthlyItems.filter(i => i.is_mikaishuu).length}件
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 担当者バッジ（クリックで顧客一覧表示） */}
          {progressLoading ? (
            <div className="text-center py-8 text-sm text-gray-400">読み込み中...</div>
          ) : monthlyItems.length === 0 ? (
            <div className="text-center py-8 text-sm text-green-600 font-medium">✓ 未処理なし</div>
          ) : (
            <>
              <div className="divide-y divide-gray-50">
                {staffSummary(monthlyItems).map(([staff, total]) => {
                  const staffItems = monthlyItems.filter(i => (i.primary_staff || '未割当') === staff)
                  const unprocessedCnt = staffItems.filter(i => !i.is_mikaishuu).length
                  const overdue = staffItems.filter(i => !i.is_mikaishuu && i.elapsed_days >= 14).length
                  const mikaishhuuCnt = staffItems.filter(i => i.is_mikaishuu).length
                  const active = monthlyShowTable && monthlyFilterStaff === staff
                  return (
                    <button key={staff} onClick={() => { setMonthlyFilterStaff(staff); setMonthlyShowTable(true) }}
                      className={`w-full flex items-center justify-between px-5 py-3 text-left transition ${active ? 'bg-yellow-50' : 'hover:bg-gray-50'}`}>
                      <span className={`text-base font-semibold ${active ? 'text-yellow-700' : 'text-gray-800'}`}>{staff}</span>
                      <div className="flex items-center gap-3 text-sm">
                        <span className="text-gray-500">未処理 <span className="font-bold text-gray-800">{unprocessedCnt}</span>件</span>
                        {overdue > 0 && (
                          <span className="text-red-500 font-bold">期日超過 {overdue}件</span>
                        )}
                        {mikaishhuuCnt > 0 && (
                          <span className="text-purple-500 font-bold">未回収 {mikaishhuuCnt}件</span>
                        )}
                        {active && <span className="text-yellow-500 text-xs">▶</span>}
                      </div>
                    </button>
                  )
                })}
                <div className="flex items-center gap-2 px-5 py-2 bg-gray-50">
                  <button
                    onClick={() => { setMonthlyFilterStaff(null); setMonthlyShowTable(true) }}
                    className={`text-sm px-3 py-1 rounded font-medium border transition ${
                      monthlyShowTable && !monthlyFilterStaff
                        ? 'bg-gray-600 border-gray-600 text-white'
                        : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-100'
                    }`}>
                    全社表示
                  </button>
                  {monthlyShowTable && (
                    <button onClick={() => { setMonthlyShowTable(false); setMonthlyFilterStaff(null) }}
                      className="text-sm text-gray-400 hover:text-gray-600 ml-auto">
                      ✕ 閉じる
                    </button>
                  )}
                </div>
              </div>

              {monthlyShowTable && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500 border-b border-gray-100">
                      <tr>
                        <th className="px-4 py-2 text-left">顧客名</th>
                        <th className="px-3 py-2 text-left w-20">主担当</th>
                        <th className="px-3 py-2 text-center w-20">資料預かり</th>
                        <th className="px-3 py-2 text-center w-16">経過</th>
                        <th className="px-3 py-2 text-center w-20">ステータス</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {monthlyItems.filter(item => !monthlyFilterStaff || (item.primary_staff || '未割当') === monthlyFilterStaff).map(item => {
                        const dateLabel = item.is_mikaishuu ? '—' : (() => { const d = new Date(item.material_date); return `${d.getMonth() + 1}/${d.getDate()}` })()
                        return (
                          <tr key={item.client_code || item.client_id} className="hover:bg-gray-50">
                            <td className="px-4 py-2.5">
                              <Link href={`/monthly?tab=月次進捗&highlight=${item.client_id}`} className="font-medium text-gray-800 hover:text-blue-600">
                                {item.client_name}
                              </Link>
                              <span className="ml-2 text-xs text-gray-400 font-mono">{item.client_code}</span>
                              {item.is_mikaishuu ? (
                                <span className="ml-1.5 text-xs font-medium bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded">未回収{item.mikaishuu_months}か月</span>
                              ) : item.months_count > 1 ? (
                                <span className="ml-1.5 text-xs font-medium bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded">{item.months_count}ヶ月</span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2.5 text-gray-600 text-xs">{item.primary_staff || '—'}</td>
                            <td className="px-3 py-2.5 text-center text-gray-600 text-xs">{dateLabel}</td>
                            <td className="px-3 py-2.5 text-center">
                              {item.is_mikaishuu ? (
                                <span className="text-xs font-bold text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full">
                                  {item.mikaishuu_months}か月
                                </span>
                              ) : item.elapsed_days >= 14 ? (
                                <span className="text-xs font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
                                  {item.elapsed_days}日
                                </span>
                              ) : (
                                <span className="text-xs text-gray-500">{item.elapsed_days}日</span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-center" onClick={e => e.stopPropagation()}>
                              {(() => {
                                const st = item.monthly_status
                                const style = st ? STATUS_STYLE[st] : null
                                return (
                                  <div className="relative inline-block">
                                    {style && (
                                      <span className={`inline-flex items-center gap-1 text-xs font-medium ${style.bg} ${style.text} px-2 py-0.5 rounded-full mb-0.5`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${style.dot} inline-block`}></span>{st}
                                      </span>
                                    )}
                                    <select
                                      value={item.monthly_status || ''}
                                      onChange={e => updateMonthlyStatus(item.client_code, item.client_id, e.target.value)}
                                      className="block w-full text-xs border border-gray-200 rounded px-1.5 py-1 text-gray-600 bg-white focus:outline-none focus:ring-1 focus:ring-blue-400 cursor-pointer"
                                    >
                                      <option value="">— 選択 —</option>
                                      {MONTHLY_STATUS_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                                    </select>
                                  </div>
                                )
                              })()}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

      </div>{/* grid end */}

      {/* ── 予定納税一覧（全幅） ── */}
      <div className="bg-white rounded-xl shadow overflow-hidden mt-8">
        <div className="bg-indigo-50 border-b border-indigo-100 px-5 py-3 flex items-center justify-between flex-wrap gap-2">
          <span className="font-bold text-indigo-700 text-sm">予定納税一覧</span>
          <div className="flex items-center gap-2">
            <button onClick={() => taxSchedNav(-1)} className="px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 text-xs">◀</button>
            <span className="text-sm font-bold text-gray-700 min-w-[72px] text-center">{taxSchedYear}年{taxSchedMonth}月</span>
            <button onClick={() => taxSchedNav(1)} className="px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 text-xs">▶</button>
          </div>
        </div>

        {taxSchedLoading ? (
          <div className="text-center py-8 text-sm text-gray-400">読み込み中...</div>
        ) : taxSchedules.length === 0 ? (
          <div className="text-center py-8 text-sm text-gray-400">この月のデータがありません</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="text-left px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('client_name')} title="押すと並べ替え">顧客名{taxSort.key === 'client_name' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-left px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('staff')} title="押すと並べ替え">担当者{taxSort.key === 'staff' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-left px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('tax_type')} title="押すと並べ替え">税目{taxSort.key === 'tax_type' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-right px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('amount')} title="押すと並べ替え">金額{taxSort.key === 'amount' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-center px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('deadline')} title="押すと並べ替え">期限{taxSort.key === 'deadline' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-center px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('payment_method')} title="押すと並べ替え">納付方法{taxSort.key === 'payment_method' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-center px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('send_date')} title="押すと並べ替え">送付日{taxSort.key === 'send_date' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-center px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('payment_date')} title="押すと並べ替え">納付日{taxSort.key === 'payment_date' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-center px-4 py-2 font-medium cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('contact_date')} title="押すと並べ替え">連絡日{taxSort.key === 'contact_date' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                  <th className="text-center px-4 py-2 font-medium w-28 cursor-pointer select-none hover:text-indigo-600 whitespace-nowrap" onClick={() => changeTaxSort('confirmation')} title="押すと並べ替え">確認{taxSort.key === 'confirmation' ? (taxSort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {[...taxOrder.map(id => taxSchedules.find(t => t.id === id)).filter((t): t is TaxSchedItem => !!t), ...taxSchedules.filter(t => !taxOrder.includes(t.id))].map(s => (
                  <tr key={s.id} className={`hover:bg-gray-50 ${s.confirmation === '済' ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-2 font-medium text-gray-800">{s.client_name}</td>
                    <td className="px-4 py-2 text-gray-600 text-xs">{s.staff || '—'}</td>
                    <td className="px-4 py-2 text-gray-600">{s.tax_type || ''}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-800">
                      <div>{s.amount || ''}</div>
                      {(s.source || s.imported_at) && (
                        <div className={`text-[10px] leading-tight whitespace-nowrap ${s.source === 'settle' ? 'text-indigo-500' : 'text-gray-400'}`}
                          title="金額の出どころと、その金額が入った日">{taxSourceLabel(s)}</div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-center text-gray-600 text-xs">{s.deadline || ''}</td>
                    <td className="px-4 py-2 text-center">
                      <select
                        className="border border-gray-200 rounded px-1 py-0.5 text-xs w-full"
                        value={s.payment_method || ''}
                        onChange={e => updateTaxSched(s.id, 'payment_method', e.target.value)}
                      >
                        <option value=""></option>
                        <option value="納付書">納付書</option>
                        <option value="ダイレクト納付">ダイレクト納付</option>
                        <option value="振替納税">振替納税</option>
                        <option value="予納">予納</option>
                        <option value="クレジット">クレジット</option>
                        <option value="ネットバンク">ネットバンク</option>
                        <option value="その他">その他</option>
                      </select>
                    </td>
                    <td className="px-4 py-2 text-center text-gray-600 text-xs">
                      <input
                        type="date"
                        className="border border-gray-200 rounded px-1 py-0.5 text-xs w-[108px]"
                        value={s.send_date || ''}
                        onChange={e => updateTaxSched(s.id, 'send_date', e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2 text-center text-gray-600 text-xs">
                      <input
                        type="date"
                        className="border border-gray-200 rounded px-1 py-0.5 text-xs w-[108px]"
                        value={s.payment_date || ''}
                        onChange={e => updateTaxSched(s.id, 'payment_date', e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2 text-center text-gray-600 text-xs">
                      <input
                        type="date"
                        className="border border-gray-200 rounded px-1 py-0.5 text-xs w-[108px]"
                        value={s.contact_date || ''}
                        onChange={e => updateTaxSched(s.id, 'contact_date', e.target.value)}
                      />
                    </td>
                    <td className="px-4 py-2 text-center">
                      <select
                        className={`border rounded px-2 py-0.5 text-xs w-full ${s.confirmation === '済' ? 'border-green-300 bg-green-50 text-green-700 font-bold' : s.confirmation === '要確認' ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200 text-gray-600'}`}
                        value={s.confirmation || ''}
                        onChange={e => updateTaxSched(s.id, 'confirmation', e.target.value)}
                      >
                        <option value="">未</option>
                        <option value="済">済</option>
                        <option value="要確認">要確認</option>
                        <option value="口座振替">口座振替</option>
                        <option value="不要">不要</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  )
}
