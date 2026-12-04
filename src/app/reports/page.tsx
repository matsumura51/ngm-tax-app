'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { allocatePotA, type PotAEntry } from '@/lib/potAlloc'
import { fetchAllRows, fetchAllRowsParallel } from '@/lib/fetchAllRows'
import { staffKey } from '@/lib/staffName'

// 業務区分ごとの配分率と分割方法
const TASK_ALLOC: Record<string, { rate: number; splitBy: 'time' | 'person' }> = {
  '記帳':  { rate: 0.35, splitBy: 'person' },
  '決算':  { rate: 0.35, splitBy: 'person' },
  '訪問':  { rate: 0.35, splitBy: 'person' },
  '来所':  { rate: 0.35, splitBy: 'person' },
  'チェック': { rate: 0.3, splitBy: 'person' },
}

function toMinutes(s: string | null | undefined): number {
  if (!s) return 0
  const str = String(s)
  if (str.includes(':')) {
    // "H:MM" 形式
    const [h, m] = str.split(':').map(Number)
    return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m)
  }
  // "H.MM" 小数形式（0.3=30分, 0.15=15分, 1.3=1時間30分）
  const val = parseFloat(str)
  if (isNaN(val)) return 0
  const hours = Math.floor(val)
  const mins = Math.round((val - hours) * 100)
  return hours * 60 + mins
}

function fmtMinutes(m: number): string {
  if (m === 0) return '—'
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

function fmtPeriod(subject: string | null, details: string | null): string {
  if (!subject) return ''
  const [sy, sm] = subject.split('-').map(Number)
  if (isNaN(sy) || isNaN(sm)) return ''
  if (!details || details === subject) return `${sy}年${sm}月分`
  const [ey, em] = details.split('-').map(Number)
  if (isNaN(ey) || isNaN(em)) return `${sy}年${sm}月分`
  if (sy === ey) return `${sy}年${sm}〜${em}月分`
  return `${sy}年${sm}月〜${ey}年${em}月分`
}

function fmtFee(n: number): string {
  return Math.round(n).toLocaleString('ja-JP') + '円'
}

function fmtRate(fee: number, minutes: number): string {
  if (minutes === 0 || fee === 0) return '—'
  const hourly = (fee / (minutes / 60))
  return Math.round(hourly).toLocaleString('ja-JP') + '円/h'
}

interface WorkEntry {
  user_name: string
  task_type: string | null
  work_minutes: number
  client_code: string
  client_name: string
  date: string
  report_content: string | null
  report_id: string
  subject: string | null
  details: string | null
}

interface ClientRow {
  client_code: string
  client_name: string
  monthly_fee: number
  total_minutes: number
  task_minutes: Record<string, number>  // task_type → minutes
  staff_alloc: Record<string, number>   // user_name → allocated fee
  staff_minutes: Record<string, number> // user_name → total minutes
  entries: WorkEntry[]                  // 明細用
}

interface StaffEntry {
  date: string
  task_type: string | null
  client_name: string | null
  work_minutes: number
  report_content: string | null
}

interface StaffRow {
  user_name: string
  total_alloc: number
  total_minutes: number
  entries: StaffEntry[]
}

interface ReportData {
  users: { name: string; division: string | null }[]
  details: {
    report_id: string; task_type: string | null; work_time: string | null
    client_code: string | null; client_name: string | null; report_content: string | null
    subject: string | null; details: string | null
  }[]
  reports: { id: string; user_name: string; date: string }[]
  progress: {
    client_code: string; year: number; fiscal_month: number | null
    monthly_fee: Record<string, string | null> | null
    monthly_fee_settlement: Record<string, string | null> | null
    monthly_fee_yearend: Record<string, string | null> | null
  }[]
  taxReturns: { client_code: string | null; year: number; tax_fee: number | null }[]
}

// 実績レポートに必要なデータを同時に読み込む（work_time入力済みの日報明細・日報・報酬・ユーザー）
async function fetchReportData(): Promise<ReportData> {
  const supabase = createClient()
  const [{ data: users }, details, reports, progress, taxReturns] = await Promise.all([
    supabase.from('users').select('name, division').order('name'),
    fetchAllRowsParallel<ReportData['details'][number]>(() => supabase
      .from('daily_report_details')
      .select('report_id, task_type, work_time, client_code, client_name, report_content, subject, details')
      .not('work_time', 'is', null)
      .order('id')),
    fetchAllRowsParallel<ReportData['reports'][number]>(() => supabase
      .from('daily_reports').select('id, user_name, date').order('id')),
    fetchAllRows<ReportData['progress'][number]>(() => supabase
      .from('monthly_progress')
      .select('client_code, monthly_fee, monthly_fee_settlement, monthly_fee_yearend, fiscal_month, year')
      .order('id')),
    fetchAllRows<ReportData['taxReturns'][number]>(() => supabase
      .from('tax_return_records')
      .select('client_code, year, tax_fee')
      .gt('tax_fee', 0)
      .order('id')),
  ])
  return { users: users || [], details, reports, progress, taxReturns }
}

export default function ReportsPage() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [loading, setLoading] = useState(false)
  const [clientRows, setClientRows] = useState<ClientRow[]>([])
  const [staffRows, setStaffRows] = useState<StaffRow[]>([])
  const [viewMode, setViewMode] = useState<'staff' | 'client'>('staff')
  const [detailRow, setDetailRow] = useState<ClientRow | null>(null)
  const [detailStaffRow, setDetailStaffRow] = useState<StaffRow | null>(null)
  const [feeBreakStaff, setFeeBreakStaff] = useState<StaffRow | null>(null)
  const [filterDivision, setFilterDivision] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [allUsers, setAllUsers] = useState<{ name: string; division: string | null }[]>([])

  useEffect(() => { load() }, [year, month])

  // 日報・報酬などのデータは月を切り替えても同じなので、ページを開いている間は1回だけ読み込んで使い回す
  const dataRef = useRef<Promise<ReportData> | null>(null)

  async function load() {
    setLoading(true)
    if (!dataRef.current) dataRef.current = fetchReportData()
    let data: ReportData
    try {
      data = await dataRef.current
    } catch (e) {
      dataRef.current = null
      alert('読み込みエラー: ' + (e instanceof Error ? e.message : String(e)))
      setLoading(false)
      return
    }
    const monthStr = String(month)

    const startDate = `${year}-${String(month).padStart(2, '0')}-01`
    const endDate = `${year}-${String(month).padStart(2, '0')}-${new Date(year, month, 0).getDate()}`

    setAllUsers(data.users)

    // client_codeがあり且つwork_timeが入力済みの明細（全期間）
    const details = data.details.filter(d => d.client_code)

    if (details.length === 0) {
      setClientRows([]); setStaffRows([]); setLoading(false); return
    }

    // 日報（全期間）を当月のものと当月より前のものに分ける（月をまたいだ配分・二重計上チェックのため）
    const reportMap: Record<string, { user_name: string; date: string }> = {}
    const priorReportIds = new Set<string>()
    const allReportDate: Record<string, string> = {}
    const allReportUser: Record<string, string> = {}
    for (const r of data.reports) {
      allReportDate[r.id] = r.date
      allReportUser[r.id] = r.user_name
      if (r.date >= startDate && r.date <= endDate) {
        reportMap[r.id] = { user_name: r.user_name, date: r.date }
      } else if (r.date < startDate) {
        priorReportIds.add(r.id)
      }
    }

    if (Object.keys(reportMap).length === 0) {
      setClientRows([]); setStaffRows([]); setLoading(false); return
    }

    // 担当者別業務時間: 当月日報の全明細（client_codeなし含む）を集計
    const staffTotalMinutes: Record<string, number> = {}
    const staffEntriesMap: Record<string, StaffEntry[]> = {}
    for (const d of data.details) {
      const rep = reportMap[d.report_id]
      if (!rep) continue
      const userName = rep.user_name
      staffTotalMinutes[userName] = (staffTotalMinutes[userName] || 0) + toMinutes(d.work_time)
      if (!staffEntriesMap[userName]) staffEntriesMap[userName] = []
      staffEntriesMap[userName].push({
        date: rep.date,
        task_type: d.task_type || null,
        client_name: d.client_name || null,
        work_minutes: toMinutes(d.work_time),
        report_content: d.report_content || null,
      })
    }
    // 日付順に並べる
    for (const entries of Object.values(staffEntriesMap)) {
      entries.sort((a, b) => a.date.localeCompare(b.date))
    }

    // monthly_progressの全年度の報酬（処理月の報酬を参照するため全年度が必要）
    const progress = data.progress

    // feeByMonth[client_code]['YYYY-M'] = fee
    const feeByMonth: Record<string, Record<string, number>> = {}
    for (const p of (progress || [])) {
      if (!feeByMonth[p.client_code]) feeByMonth[p.client_code] = {}
      for (const [m, f] of Object.entries(p.monthly_fee || {})) {
        if (f) feeByMonth[p.client_code][`${p.year}-${m}`] = Number(String(f).replace(/[^0-9]/g, ''))
      }
    }

    // 決算報酬（decision fee）が登録されている顧客: 決算月・金額を取得。
    // 決算月=12月の場合、翌月（1月）の実績は翌年のレポートで扱うことになるため、
    // 前年12月分の決算報酬（year-1のレコード）も対象に含める
    interface SettlementInfo { fiscalYear: number; fiscalMonth: number; fee: number; nextY: number; nextM: number }
    const settlementInfo: Record<string, SettlementInfo> = {}
    for (const p of (progress || [])) {
      if (!p.fiscal_month) continue
      if (p.year !== year && !(p.year === year - 1 && p.fiscal_month === 12)) continue
      const raw = (p.monthly_fee_settlement || {})[String(p.fiscal_month)]
      const fee = raw ? Number(String(raw).replace(/[^0-9]/g, '')) : 0
      if (fee <= 0) continue
      const nextY = p.fiscal_month === 12 ? p.year + 1 : p.year
      const nextM = p.fiscal_month === 12 ? 1 : p.fiscal_month + 1
      settlementInfo[p.client_code] = { fiscalYear: p.year, fiscalMonth: p.fiscal_month, fee, nextY, nextM }
    }

    // 年末調整報酬が登録されている顧客: 1月分の金額を取得。
    // 年末調整の実績は前年10月〜当年3月に計上されるため、10〜12月のレポートは翌年1月分（year+1のレコード）、
    // 1〜3月のレポートは当年1月分を対象にする（4〜9月は年末調整の配分なし）
    const yearendFeeYear = month >= 10 ? year + 1 : year
    const yearendInfo: Record<string, { fee: number; feeYear: number }> = {}
    for (const p of (progress || [])) {
      if (month >= 4 && month <= 9) break
      if (p.year !== yearendFeeYear) continue
      const raw = (p.monthly_fee_yearend || {})['1']
      const fee = raw ? Number(String(raw).replace(/[^0-9]/g, '')) : 0
      if (fee <= 0) continue
      yearendInfo[p.client_code] = { fee, feeYear: p.year }
    }
    // 処理期間（subject〜details）が含む月キー（'YYYY-M'）の一覧。範囲指定なしはレポート対象月のみ
    const monthsInRange = (subject: string | null, details: string | null, fallbackKey: string = `${year}-${monthStr}`): string[] => {
      if (!subject) return [fallbackKey]
      const [sy, sm] = subject.split('-').map(Number)
      const endStr = details || subject
      const [ey, em] = endStr.split('-').map(Number)
      if (isNaN(sy) || isNaN(sm) || isNaN(ey) || isNaN(em)) return [fallbackKey]
      const keys: string[] = []
      let y = sy, m = sm, guard = 0
      while ((y < ey || (y === ey && m <= em)) && guard < 600) {
        keys.push(`${y}-${m}`)
        m++; if (m > 12) { m = 1; y++ }
        guard++
      }
      return keys
    }

    // 基準月から指定ヶ月数以内かどうか（年をまたぐ場合にも対応）
    const inMonthWindow = (baseYear: number, baseMonth: number, span: number, ry: number, rm: number): boolean => {
      for (let i = 0; i < span; i++) {
        const mm = ((baseMonth - 1 + i) % 12) + 1
        const yy = baseYear + Math.floor((baseMonth - 1 + i) / 12)
        if (ry === yy && rm === mm) return true
      }
      return false
    }

    // 指定した業務区分について、対象月の窓の中で計上した全担当者と、各担当者が最初に計上した月（'YYYY-M'）を
    // 顧問先ごとに集計する（複数月にまたがって計上されても良い区分の配分に使う）
    function earliestStaffByClient(
      taskType: string,
      hasFee: (code: string) => boolean,
      inWindow: (code: string, ry: number, rm: number) => boolean
    ): Record<string, { totalStaff: number; earliestKeyByUser: Record<string, string> }> {
      const earliestByUser: Record<string, Record<string, { y: number; m: number }>> = {}
      for (const d of details!) {
        if (!d.client_code || d.task_type !== taskType || !hasFee(d.client_code)) continue
        const rdate = allReportDate[d.report_id]
        const user = allReportUser[d.report_id]
        if (!rdate || !user) continue
        const [ry, rm] = rdate.split('-').map(Number)
        if (!inWindow(d.client_code, ry, rm)) continue
        if (!earliestByUser[d.client_code]) earliestByUser[d.client_code] = {}
        const cur = earliestByUser[d.client_code][user]
        if (!cur || ry < cur.y || (ry === cur.y && rm < cur.m)) earliestByUser[d.client_code][user] = { y: ry, m: rm }
      }
      const result: Record<string, { totalStaff: number; earliestKeyByUser: Record<string, string> }> = {}
      for (const [code, byUser] of Object.entries(earliestByUser)) {
        const earliestKeyByUser: Record<string, string> = {}
        for (const [user, ym] of Object.entries(byUser)) earliestKeyByUser[user] = `${ym.y}-${ym.m}`
        result[code] = { totalStaff: Object.keys(byUser).length, earliestKeyByUser }
      }
      return result
    }

    // 決算65%: 作成・チェックいずれも「決算」区分で計上されるため、決算月から半年以内なら月をまたいでも良い
    const settlementDecisionInfo = earliestStaffByClient(
      '決算',
      code => !!settlementInfo[code],
      (code, ry, rm) => inMonthWindow(settlementInfo[code].fiscalYear, settlementInfo[code].fiscalMonth, 7, ry, rm)
    )

    // 年末調整: 前年10月〜当年3月の間に「年末調整」区分で計上した全担当者で均等割（複数月にまたがってもOK）
    const yearendDecisionInfo = earliestStaffByClient(
      '年末調整',
      code => !!yearendInfo[code],
      (code, ry, rm) => inMonthWindow(yearendInfo[code].feeYear - 1, 10, 6, ry, rm)
    )

    // 確定申告報酬（税抜）: 確定申告進捗の年分ごとの報酬を、日報で「確定申告」区分・年度がその年分の入力をした全担当者で均等割。
    // 各担当者は自分が最初に入力した月のレポートで受け取る（月をまたいでもOK、二重に受け取らない）
    const taxReturnFee: Record<string, number> = {}  // 'コード|年' → 報酬
    for (const t of data.taxReturns) {
      if (t.client_code && t.tax_fee && t.tax_fee > 0) taxReturnFee[`${t.client_code}|${t.year}`] = t.tax_fee
    }
    const taxReturnStaff: Record<string, Record<string, string>> = {}  // 'コード|年' → 担当者 → 最初に入力した月'YYYY-M'
    for (const d of details) {
      if (d.task_type !== '確定申告' || !d.client_code) continue
      const fy = parseInt(String(d.subject || '').slice(0, 4), 10)
      if (isNaN(fy)) continue
      const k = `${d.client_code}|${fy}`
      if (!taxReturnFee[k]) continue
      const rdate = allReportDate[d.report_id], user = allReportUser[d.report_id]
      if (!rdate || !user) continue
      const [ry, rm] = rdate.split('-').map(Number)
      if (!taxReturnStaff[k]) taxReturnStaff[k] = {}
      const cur = taxReturnStaff[k][user]
      if (!cur) { taxReturnStaff[k][user] = `${ry}-${rm}`; continue }
      const [cy, cm] = cur.split('-').map(Number)
      if (ry < cy || (ry === cy && rm < cm)) taxReturnStaff[k][user] = `${ry}-${rm}`
    }

    // 月額報酬が無く決算報酬のみの法人かどうか
    const hasNoMonthlyFee = (code: string): boolean => !Object.values(feeByMonth[code] || {}).some(f => f > 0)

    // 決算報酬のみの法人向け: 決算報酬の70%を「記帳・訪問・来所・チェック」に通常のTASK_ALLOCレートで配分する。
    // 決算65%と同じ仕組み（決算月から半年以内・複数月にまたがってもOK・各担当者は最初に計上した月で受け取る）を
    // 記帳・訪問・来所・チェックそれぞれに適用する
    const decisionOnlyTaskInfo: Record<string, Record<string, { totalStaff: number; earliestKeyByUser: Record<string, string> }>> = {}
    for (const tt of ['記帳', '訪問', '来所', 'チェック']) {
      decisionOnlyTaskInfo[tt] = earliestStaffByClient(
        tt,
        code => !!settlementInfo[code] && hasNoMonthlyFee(code),
        (code, ry, rm) => inMonthWindow(settlementInfo[code].fiscalYear, settlementInfo[code].fiscalMonth, 7, ry, rm)
      )
    }

    // ある実績（訪問・来所）の対象期間（subject〜details。無指定ならfallbackKeyの月）が
    // 決算月または翌月に該当するかどうか。レポートを開いている月ではなく実績自体の対象期間で判定する
    const inFiscalOrNextMonth = (st: SettlementInfo, subject: string | null, detailsField: string | null, fallbackKey: string): boolean => {
      const months = subject ? monthsInRange(subject, detailsField) : [fallbackKey]
      return months.some(key => {
        const [ky, km] = key.split('-').map(Number)
        return (ky === st.fiscalYear && km === st.fiscalMonth) || (ky === st.nextY && km === st.nextM)
      })
    }

    // 訪問来所35%の二重配分防止: 過去のレポートで既に「決算月・翌月が対象期間の訪問／来所」が
    // 計上済みかどうかを顧客ごとに判定する（実績が先に発生した月が優先してそのまま独占する仕様）
    const settlementVisitClaimed: Record<string, boolean> = {}
    for (const d of details) {
      if (!d.client_code || (d.task_type !== '訪問' && d.task_type !== '来所')) continue
      const st = settlementInfo[d.client_code]
      if (!st || !priorReportIds.has(d.report_id)) continue
      const rdate = allReportDate[d.report_id]
      if (!rdate) continue
      const [ry, rm] = rdate.split('-').map(Number)
      if (inFiscalOrNextMonth(st, d.subject, d.details, `${ry}-${rm}`)) {
        settlementVisitClaimed[d.client_code] = true
      }
    }

    // Pot A（月額報酬ベースの通常配分）：全期間の日報から「顧問先×処理対象月×区分」ごとに計上した全担当者を集め、人数均等割する。
    // 後から別の月のレポートで同じ対象月・区分を計上した担当者とも折半し、各担当者は最初に計上した月のレポートで受け取る（src/lib/potAlloc.ts）。
    // 決算報酬が登録されている法人の「決算」区分は決算報酬側（Pot B）専属のため対象外
    const potAEntries: PotAEntry[] = []
    for (const d of details) {
      const rdate = allReportDate[d.report_id]
      const user = allReportUser[d.report_id]
      if (!d.client_code || !rdate || !user) continue
      const tt = d.task_type || 'その他'
      if (tt === '決算' && settlementInfo[d.client_code]) continue
      const [ry, rm] = rdate.split('-').map(Number)
      const reportKey = `${ry}-${rm}`
      potAEntries.push({ client_code: d.client_code, task_type: tt, user, reportKey, months: monthsInRange(d.subject, d.details, reportKey) })
    }
    const potA = allocatePotA(potAEntries, feeByMonth, TASK_ALLOC, `${year}-${Number(monthStr)}`)

    // WorkEntryを組み立て（当月の日報に紐づくものだけ）
    const entries: WorkEntry[] = details
      .filter(d => d.client_code && reportMap[d.report_id])
      .map(d => ({
        user_name: reportMap[d.report_id]?.user_name || '不明',
        task_type: d.task_type,
        work_minutes: toMinutes(d.work_time),
        client_code: d.client_code!,
        client_name: d.client_name || d.client_code!,
        date: reportMap[d.report_id]?.date || '',
        report_content: d.report_content || null,
        report_id: d.report_id,
        subject: d.subject || null,
        details: d.details || null,
      }))
      .sort((a, b) => a.date.localeCompare(b.date))

    // クライアントごとに集計
    const clientMap: Record<string, ClientRow> = {}
    for (const e of entries) {
      if (!clientMap[e.client_code]) {
        clientMap[e.client_code] = {
          client_code: e.client_code,
          client_name: e.client_name,
          monthly_fee: 0,  // 配分計算後に実際の配分原資額で上書きする
          total_minutes: 0,
          task_minutes: {},
          staff_alloc: {},
          staff_minutes: {},
          entries: [],
        }
      }
      const row = clientMap[e.client_code]
      row.total_minutes += e.work_minutes
      const tt = e.task_type || 'その他'
      row.task_minutes[tt] = (row.task_minutes[tt] || 0) + e.work_minutes
      row.staff_minutes[e.user_name] = (row.staff_minutes[e.user_name] || 0) + e.work_minutes
      row.entries.push(e)
    }

    // 報酬配分を計算。処理期間（subject〜details）が含む各月の「登録済み」報酬を合算して評価するため、
    // 複数月分をまとめて処理した実績はその分だけ正しく多く評価され、未登録月は0円のまま（他月からの借用なし）
    for (const row of Object.values(clientMap)) {
      const rowEntries = entries.filter(e => e.client_code === row.client_code)
      let potBCTotal = 0  // 決算報酬・年末調整報酬のうち今月実際に配分した額（表示用「月次報酬」に含める）

      // 決算報酬（Pot B）: 決算報酬が登録されている法人は、決算・訪問来所の配分方法を月額報酬（Pot A）とは
      // 別の原資として配分する。いずれも実績が先に発生した月が独占する（二重配分防止）
      const st = settlementInfo[row.client_code]
      if (st && hasNoMonthlyFee(row.client_code)) {
        // 月額報酬が無く決算報酬のみの法人: 決算報酬を「決算30%（決算区分の担当者で均等割）」と
        // 「70%（記帳・訪問・来所・チェックを通常のTASK_ALLOCレートで配分）」に分割する
        const thisMonthKey = `${year}-${Number(monthStr)}`
        const decisionInfo = settlementDecisionInfo[row.client_code]
        if (decisionInfo && decisionInfo.totalStaff > 0) {
          const share = (st.fee * 0.30) / decisionInfo.totalStaff
          for (const [user, key] of Object.entries(decisionInfo.earliestKeyByUser)) {
            if (key === thisMonthKey) {
              row.staff_alloc[user] = (row.staff_alloc[user] || 0) + share
              potBCTotal += share
            }
          }
        }
        const pool70 = st.fee * 0.70
        const rawPools70: Record<string, number> = {}
        for (const [taskType, alloc] of Object.entries(TASK_ALLOC)) {
          if (taskType === '決算') continue
          const info = decisionOnlyTaskInfo[taskType]?.[row.client_code]
          if (!info || info.totalStaff === 0) continue
          rawPools70[taskType] = alloc.rate * pool70
        }
        const totalRaw70 = Object.values(rawPools70).reduce((s, v) => s + v, 0)
        if (totalRaw70 === 0) {
          // 記帳・訪問・来所・チェックが決算サイクル中に一件も無い場合、70%分も決算区分の担当者に配分する（報酬全額を配分）
          if (decisionInfo && decisionInfo.totalStaff > 0) {
            const share70 = pool70 / decisionInfo.totalStaff
            for (const [user, key] of Object.entries(decisionInfo.earliestKeyByUser)) {
              if (key === thisMonthKey) {
                row.staff_alloc[user] = (row.staff_alloc[user] || 0) + share70
                potBCTotal += share70
              }
            }
          }
        } else {
          // 実際に動きがあった区分の間でrate比に応じて70%を「使い切る」よう配分する（超過時は縮小、不足時は拡大）。
          // 記帳・来所・チェックが無く訪問だけの場合等、70%分が宙に浮かず全額配分されるようにする。
          // 区分ごとの配分額は、その区分を計上した担当者で人数均等割する（記帳も含め時間比ではない）
          const normFactor70 = pool70 / totalRaw70
          for (const [taskType, rawPool] of Object.entries(rawPools70)) {
            const info = decisionOnlyTaskInfo[taskType][row.client_code]
            const poolAmt = rawPool * normFactor70
            const share = poolAmt / info.totalStaff
            for (const [user, key] of Object.entries(info.earliestKeyByUser)) {
              if (key === thisMonthKey) {
                row.staff_alloc[user] = (row.staff_alloc[user] || 0) + share
                potBCTotal += share
              }
            }
          }
        }
        // 決算報酬のみの法人は月額報酬が無いため、Pot A（月額報酬ベースの通常配分）は発生しない
      } else if (st) {
        // 月額報酬もある法人向け: 決算65%（決算区分の担当者で均等割）／訪問来所35%（決算月・翌月の担当者で均等割）
        const decisionInfo = settlementDecisionInfo[row.client_code]
        if (decisionInfo && decisionInfo.totalStaff > 0) {
          const share = (st.fee * 0.65) / decisionInfo.totalStaff
          const thisMonthKey = `${year}-${Number(monthStr)}`
          for (const [user, key] of Object.entries(decisionInfo.earliestKeyByUser)) {
            if (key === thisMonthKey) {
              row.staff_alloc[user] = (row.staff_alloc[user] || 0) + share
              potBCTotal += share
            }
          }
        }
        // 訪問・来所は「決算区分の実績が実際にある」場合、決算報酬35%を"追加で"決算月・翌月の担当者に配分する。
        // 月額報酬（Pot A）側の訪問・来所配分とは完全に別枠（月額報酬側は除外しない＝二重に受け取れる）。
        // 対象期間（subject〜details）が決算月・翌月に該当する実績のみが対象（レポートを開いている月ではない。
        // 例：9月のレポートに計上されていても、対象期間が7月分なら決算月7月分として扱う）
        const hasDecisionActivity = !!decisionInfo && decisionInfo.totalStaff > 0
        const thisReportKey = `${year}-${Number(monthStr)}`
        const settlementVisitEntries = hasDecisionActivity
          ? rowEntries.filter(e => (e.task_type === '訪問' || e.task_type === '来所') && inFiscalOrNextMonth(st, e.subject, e.details, thisReportKey))
          : []
        if (settlementVisitEntries.length > 0 && !settlementVisitClaimed[row.client_code]) {
          const visitUsers = Array.from(new Set(settlementVisitEntries.map(e => e.user_name)))
          const share = (st.fee * 0.35) / visitUsers.length
          for (const u of visitUsers) row.staff_alloc[u] = (row.staff_alloc[u] || 0) + share
          potBCTotal += share * visitUsers.length
        }
        // 決算区分は常にPot B（決算報酬）側で配分するため、Pot Aの対象からは除外済み（potAEntries構築時）。
        // 訪問・来所は月額報酬（Pot A）側でも通常通り配分する。
      }

      // 年末調整報酬: 登録がある法人は全額を「年末調整」区分の担当者に配分する。
      // 複数月にまたがって計上されても良く、各担当者は自分が最初に計上した月のレポートでのみ受け取る
      const ye = yearendInfo[row.client_code]
      if (ye) {
        const yearendStaff = yearendDecisionInfo[row.client_code]
        if (yearendStaff && yearendStaff.totalStaff > 0) {
          const share = ye.fee / yearendStaff.totalStaff
          const thisMonthKey = `${year}-${Number(monthStr)}`
          for (const [user, key] of Object.entries(yearendStaff.earliestKeyByUser)) {
            if (key === thisMonthKey) {
              row.staff_alloc[user] = (row.staff_alloc[user] || 0) + share
              potBCTotal += share
            }
          }
        }
        // 年末調整はTASK_ALLOCに含まれずPot Aでは元々配分されないため、rowEntriesからの除外は不要
      }

      // 確定申告報酬：年分ごとに、日報で確定申告を入力した担当者で均等割（最初に入力した月で受け取る）
      {
        const thisMonthKey = `${year}-${Number(monthStr)}`
        for (const [k, byUser] of Object.entries(taxReturnStaff)) {
          if (!k.startsWith(row.client_code + '|')) continue
          const users = Object.keys(byUser)
          const share = taxReturnFee[k] / users.length
          for (const u of users) {
            if (byUser[u] !== thisMonthKey) continue
            row.staff_alloc[u] = (row.staff_alloc[u] || 0) + share
            potBCTotal += share
          }
        }
      }

      // Pot A（月額報酬ベースの通常配分）。表示用「月次報酬」＝ 当月に初めて処理対象になった月の報酬 ＋ 決算報酬・年末調整の今月配分分
      const pa = potA[row.client_code]
      const potATotal = pa?.displayFee || 0
      for (const [user, amt] of Object.entries(pa?.alloc || {})) {
        row.staff_alloc[user] = (row.staff_alloc[user] || 0) + amt
      }

      // 表示用「月次報酬」を、実際に配分原資となった額（Pot A＋決算報酬・年末調整の今月配分分）で上書きする
      row.monthly_fee = potATotal + potBCTotal
    }

    const rows = Object.values(clientMap).sort((a, b) => b.monthly_fee - a.monthly_fee)
    setClientRows(rows)

    // 担当者別集計
    const staffMap: Record<string, StaffRow> = {}
    for (const row of rows) {
      for (const [user, alloc] of Object.entries(row.staff_alloc)) {
        if (!staffMap[user]) staffMap[user] = { user_name: user, total_alloc: 0, total_minutes: 0, entries: [] }
        staffMap[user].total_alloc += alloc
      }
    }
    // 業務時間は全明細（client_codeなし含む）から取得
    for (const [user, mins] of Object.entries(staffTotalMinutes)) {
      if (!staffMap[user]) staffMap[user] = { user_name: user, total_alloc: 0, total_minutes: 0, entries: [] }
      staffMap[user].total_minutes = mins
      staffMap[user].entries = staffEntriesMap[user] || []
    }
    setStaffRows(Object.values(staffMap).sort((a, b) => b.total_alloc - a.total_alloc))
    setLoading(false)
  }

  const totalFee = clientRows.reduce((s, r) => s + r.monthly_fee, 0)
  // 顧問先別実績の検索（顧問先名・コードの部分一致。全角半角・大文字小文字は区別しない）
  const searchKey = (v: string) => v.normalize('NFKC').toLowerCase().replace(/s/g, '')
  const filteredClientRows = clientSearch.trim()
    ? clientRows.filter(r => searchKey(r.client_name).includes(searchKey(clientSearch)) || searchKey(r.client_code).includes(searchKey(clientSearch)))
    : clientRows
  const filteredFee = filteredClientRows.reduce((s, r) => s + r.monthly_fee, 0)
  const filteredMinutes = filteredClientRows.reduce((s, r) => s + r.total_minutes, 0)
  const totalMinutes = clientRows.reduce((s, r) => s + r.total_minutes, 0)

  function handlePrint() {
    const label = viewMode === 'staff' ? '担当者別実績' : '顧問先別実績'
    const title = `実績レポート ${year}年${month}月 ${label}`

    let tableHTML = ''
    if (viewMode === 'staff') {
      tableHTML = `<table>
        <thead><tr><th>担当者</th><th>配分報酬合計</th><th>業務時間合計</th><th>時間単価</th></tr></thead>
        <tbody>${staffRows.map(r => `<tr>
          <td>${r.user_name}</td>
          <td style="text-align:right">${fmtFee(r.total_alloc)}</td>
          <td style="text-align:right">${fmtMinutes(r.total_minutes)}</td>
          <td style="text-align:right">${fmtRate(r.total_alloc, r.total_minutes)}</td>
        </tr>`).join('')}</tbody>
        <tfoot><tr>
          <td>合計</td>
          <td style="text-align:right">${fmtFee(staffRows.reduce((s, r) => s + r.total_alloc, 0))}</td>
          <td style="text-align:right">${fmtMinutes(staffRows.reduce((s, r) => s + r.total_minutes, 0))}</td>
          <td></td>
        </tr></tfoot>
      </table>`
    } else {
      tableHTML = `<table>
        <thead><tr><th>顧客名</th><th>月次報酬</th><th>業務時間</th><th>時間単価</th><th>担当者別配分</th></tr></thead>
        <tbody>${clientRows.map(r => {
          const hourly = r.total_minutes > 0 && r.monthly_fee > 0 ? r.monthly_fee / (r.total_minutes / 60) : 0
          const color = hourly > 0 && hourly < 3000 ? 'red' : hourly >= 5000 ? 'green' : 'black'
          const staffStr = Object.entries(r.staff_alloc).map(([u, a]) => `${u}：${Math.round(a).toLocaleString()}円`).join('　')
          return `<tr>
            <td>${r.client_name}</td>
            <td style="text-align:right">${r.monthly_fee > 0 ? Math.round(r.monthly_fee).toLocaleString('ja-JP') + '円' : '未入力'}</td>
            <td style="text-align:right">${fmtMinutes(r.total_minutes)}</td>
            <td style="text-align:right;color:${color}">${fmtRate(r.monthly_fee, r.total_minutes)}</td>
            <td>${staffStr}</td>
          </tr>`
        }).join('')}</tbody>
      </table>`
    }

    const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><title>${title}</title>
<style>
body{font-family:'Hiragino Kaku Gothic ProN','Meiryo',sans-serif;font-size:12px;margin:20px}
h1{font-size:16px;margin-bottom:4px}p{color:#666;font-size:10px;margin-bottom:16px}
table{width:100%;border-collapse:collapse}
th{background:#f3f4f6;text-align:left;padding:6px 8px;border:1px solid #e5e7eb;font-size:11px}
td{padding:6px 8px;border:1px solid #e5e7eb;font-size:11px}
tfoot td{font-weight:bold;background:#f9fafb}
@media print{@page{margin:15mm}}
</style></head><body>
<h1>${title}</h1>
<p>記帳・決算35%／訪問・来所35%（人数均等割）／チェック30% を報酬から配分</p>
${tableHTML}
<script>window.onload=function(){window.print()}<\/script>
</body></html>`

    const w = window.open('', '_blank')
    if (w) { w.document.write(html); w.document.close() }
  }

  function handleExcel() {
    const BOM = '﻿'
    let csv = BOM

    if (viewMode === 'staff') {
      csv += '担当者,配分報酬合計,業務時間合計,時間単価\r\n'
      csv += staffRows.map(r => [
        r.user_name,
        Math.round(r.total_alloc),
        fmtMinutes(r.total_minutes),
        r.total_minutes > 0 && r.total_alloc > 0 ? Math.round(r.total_alloc / (r.total_minutes / 60)) : '',
      ].join(',')).join('\r\n')
      const totalAlloc = staffRows.reduce((s, r) => s + r.total_alloc, 0)
      const totalMins = staffRows.reduce((s, r) => s + r.total_minutes, 0)
      csv += `\r\n合計,${Math.round(totalAlloc)},${fmtMinutes(totalMins)},`
    } else {
      csv += '顧客名,顧客コード,月次報酬,業務時間,時間単価,担当者別配分\r\n'
      csv += clientRows.map(r => {
        const hourly = r.total_minutes > 0 && r.monthly_fee > 0 ? Math.round(r.monthly_fee / (r.total_minutes / 60)) : ''
        const staffStr = Object.entries(r.staff_alloc).map(([u, a]) => `${u}：${Math.round(a).toLocaleString()}円`).join(' ')
        return [`"${r.client_name}"`, r.client_code, r.monthly_fee || '', fmtMinutes(r.total_minutes), hourly, `"${staffStr}"`].join(',')
      }).join('\r\n')
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `実績レポート_${year}年${month}月_${viewMode === 'staff' ? '担当者別' : '顧問先別'}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-800 mb-1">実績レポート</h1>
      <p className="text-xs text-gray-500 mb-5">
        記帳・決算35%／訪問・来所35%（人数均等割）／チェック30% を報酬から配分
      </p>

      {/* 年月セレクター */}
      <div className="flex items-center gap-3 mb-6">
        <select value={year} onChange={e => setYear(Number(e.target.value))}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm">
          {[2023, 2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}年</option>)}
        </select>
        <select value={month} onChange={e => setMonth(Number(e.target.value))}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm">
          {Array.from({ length: 12 }, (_, i) => i + 1).map(m =>
            <option key={m} value={m}>{m}月</option>
          )}
        </select>
        <span className="text-sm text-gray-500">{year}年{month}月 集計</span>
      </div>

      {/* 業務明細モーダル */}
      {detailRow && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setDetailRow(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <div className="font-bold text-gray-800 text-lg">{detailRow.client_name}</div>
                <div className="text-xs text-gray-500 mt-0.5">{year}年{month}月 業務明細　合計：{fmtMinutes(detailRow.total_minutes)}</div>
              </div>
              <button onClick={() => setDetailRow(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <div className="overflow-y-auto flex-1">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 border-b sticky top-0">
                  <tr>
                    <th className="px-4 py-2 text-left w-24">日付</th>
                    <th className="px-3 py-2 text-left w-20">担当者</th>
                    <th className="px-3 py-2 text-left w-20">業務区分</th>
                    <th className="px-3 py-2 text-left w-24">処理月</th>
                    <th className="px-3 py-2 text-right w-16">時間</th>
                    <th className="px-3 py-2 text-left">作業内容</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {detailRow.entries.map((e, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-4 py-2.5 text-gray-600 text-xs">{e.date}</td>
                      <td className="px-3 py-2.5 text-gray-700 text-xs">{e.user_name}</td>
                      <td className="px-3 py-2.5">
                        {e.task_type && (
                          <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">{e.task_type}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-purple-700 font-medium">{fmtPeriod(e.subject, e.details)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-gray-600">{fmtMinutes(e.work_minutes)}</td>
                      <td className="px-3 py-2.5 text-gray-600 text-xs">{e.report_content || ''}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-gray-50 border-t-2 border-gray-200 sticky bottom-0">
                  <tr>
                    <td colSpan={4} className="px-4 py-2 font-bold text-gray-700 text-xs">合計</td>
                    <td className="px-3 py-2 text-right font-bold font-mono text-xs text-gray-800">{fmtMinutes(detailRow.total_minutes)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 担当者別業務明細モーダル */}
      {detailStaffRow && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setDetailStaffRow(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b">
              <div>
                <div className="font-bold text-gray-800 text-lg">{detailStaffRow.user_name}</div>
                <div className="text-xs text-gray-500 mt-0.5">{year}年{month}月 業務明細　合計：{fmtMinutes(detailStaffRow.total_minutes)}</div>
              </div>
              <button onClick={() => setDetailStaffRow(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <div className="overflow-y-auto flex-1">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 border-b sticky top-0">
                  <tr>
                    <th className="px-4 py-2 text-left w-24">日付</th>
                    <th className="px-3 py-2 text-left w-24">業務区分</th>
                    <th className="px-3 py-2 text-left">顧客名</th>
                    <th className="px-3 py-2 text-right w-16">時間</th>
                    <th className="px-3 py-2 text-left">作業内容</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {detailStaffRow.entries.map((e, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-4 py-2.5 text-gray-600 text-xs">{e.date}</td>
                      <td className="px-3 py-2.5">
                        {e.task_type && <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">{e.task_type}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-gray-700 text-xs">{e.client_name || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-gray-600">{fmtMinutes(e.work_minutes)}</td>
                      <td className="px-3 py-2.5 text-gray-600 text-xs">{e.report_content || ''}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-gray-50 border-t-2 border-gray-200 sticky bottom-0">
                  <tr>
                    <td colSpan={3} className="px-4 py-2 font-bold text-gray-700 text-xs">合計</td>
                    <td className="px-3 py-2 text-right font-bold font-mono text-xs text-gray-800">{fmtMinutes(detailStaffRow.total_minutes)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 配分報酬内訳モーダル */}
      {feeBreakStaff && (() => {
        const items = clientRows
          .filter(r => (r.staff_alloc[feeBreakStaff.user_name] || 0) > 0)
          .map(r => ({ client_name: r.client_name, alloc: r.staff_alloc[feeBreakStaff.user_name] }))
          .sort((a, b) => b.alloc - a.alloc)
        return (
          <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setFeeBreakStaff(null)}>
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between px-6 py-4 border-b">
                <div>
                  <div className="font-bold text-gray-800 text-lg">{feeBreakStaff.user_name}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{year}年{month}月 配分報酬内訳　合計：{fmtFee(feeBreakStaff.total_alloc)}</div>
                </div>
                <button onClick={() => setFeeBreakStaff(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
              </div>
              <div className="overflow-y-auto flex-1">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500 border-b sticky top-0">
                    <tr>
                      <th className="px-4 py-2 text-left">顧客名</th>
                      <th className="px-4 py-2 text-right w-32">配分報酬</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {items.map((item, i) => (
                      <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50/50'}>
                        <td className="px-4 py-2.5 text-gray-700 text-xs">{item.client_name}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-blue-700">{fmtFee(item.alloc)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-gray-50 border-t-2 border-gray-200 sticky bottom-0">
                    <tr>
                      <td className="px-4 py-2 font-bold text-gray-700 text-xs">合計（{items.length}社）</td>
                      <td className="px-4 py-2 text-right font-bold font-mono text-xs text-blue-800">{fmtFee(feeBreakStaff.total_alloc)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        )
      })()}

      {/* サマリーカード */}
      {!loading && (
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-blue-50 rounded-xl p-4">
            <div className="text-xs text-blue-400 mb-1">月次報酬合計</div>
            <div className="text-2xl font-bold text-blue-700">{Math.round(totalFee).toLocaleString('ja-JP')}円</div>
          </div>
          <div className="bg-indigo-50 rounded-xl p-4">
            <div className="text-xs text-indigo-400 mb-1">総業務時間</div>
            <div className="text-2xl font-bold text-indigo-700">{fmtMinutes(totalMinutes)}</div>
          </div>
          <div className="bg-green-50 rounded-xl p-4">
            <div className="text-xs text-green-400 mb-1">平均時間単価</div>
            <div className="text-2xl font-bold text-green-700">{fmtRate(totalFee, totalMinutes)}</div>
          </div>
        </div>
      )}

      {/* 表切り替えタブ ＋ 所属フィルター ＋ 印刷・エクスポート */}
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {(['staff', 'client'] as const).map(v => (
          <button key={v} onClick={() => setViewMode(v)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              viewMode === v ? 'bg-blue-600 text-white' : 'bg-white border border-gray-300 text-gray-600 hover:bg-gray-50'
            }`}>
            {v === 'staff' ? '担当者別実績' : '顧問先別実績'}
          </button>
        ))}
        {Array.from(new Set(allUsers.map(u => u.division).filter(Boolean))).length > 0 && (
          <select value={filterDivision} onChange={e => setFilterDivision(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700 ml-2">
            <option value="">所属（全チーム）</option>
            {(Array.from(new Set(allUsers.map(u => u.division).filter(Boolean))).sort() as string[]).map(d => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
        {viewMode === 'client' && (
          <div className="relative ml-2">
            <input value={clientSearch} onChange={e => setClientSearch(e.target.value)}
              placeholder="顧問先名・コードで検索"
              className="border border-gray-300 rounded-lg pl-3 pr-8 py-2 text-sm w-56 focus:outline-none focus:ring-2 focus:ring-blue-500" />
            {clientSearch && (
              <button onClick={() => setClientSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-sm">×</button>
            )}
          </div>
        )}
        <div className="ml-auto flex gap-2">
          <button onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition">
            🖨️ 印刷
          </button>
          <button onClick={handleExcel}
            className="flex items-center gap-1.5 px-3 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition">
            📊 Excelエクスポート
          </button>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">読み込み中...</div>
      ) : viewMode === 'staff' ? (
        /* ── 担当者別 ── */
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <div className="px-5 py-3 border-b bg-gray-50 text-xs text-gray-500 font-medium">
            担当者別実績（{year}年{month}月）
          </div>
          {(() => {
            const staffDivMap: Record<string, string> = {}
            for (const u of allUsers) if (u.name && u.division) staffDivMap[staffKey(u.name)] = u.division
            const hasDivisions = allUsers.some(u => u.division)

            const filteredStaff = filterDivision
              ? staffRows.filter(r => staffDivMap[staffKey(r.user_name)] === filterDivision)
              : staffRows

            if (filteredStaff.length === 0) return (
              <div className="text-center py-12 text-gray-400">データがありません</div>
            )

            // チーム別集計
            const divSummary: Record<string, { alloc: number; minutes: number }> = {}
            for (const r of filteredStaff) {
              const div = staffDivMap[staffKey(r.user_name)] || '未設定'
              if (!divSummary[div]) divSummary[div] = { alloc: 0, minutes: 0 }
              divSummary[div].alloc += r.total_alloc
              divSummary[div].minutes += r.total_minutes
            }
            const divKeys = Object.keys(divSummary).sort()

            return (
              <>
                {/* チーム集計 */}
                {hasDivisions && !filterDivision && divKeys.length > 1 && (
                  <div className="border-b border-gray-100 px-5 py-3 bg-indigo-50/60">
                    <div className="text-xs font-semibold text-indigo-600 mb-2">チーム別集計</div>
                    <div className="flex flex-wrap gap-4">
                      {divKeys.map(div => (
                        <div key={div} className="text-xs bg-white border border-indigo-200 rounded-lg px-3 py-2 min-w-[180px]">
                          <div className="font-bold text-indigo-700 mb-1">{div}</div>
                          <div className="flex gap-4 text-gray-600">
                            <span>報酬配分 <span className="font-bold text-blue-700">{fmtFee(divSummary[div].alloc)}</span></span>
                            <span>時間 <span className="font-bold">{fmtMinutes(divSummary[div].minutes)}</span></span>
                            <span>単価 <span className="font-bold text-green-700">{fmtRate(divSummary[div].alloc, divSummary[div].minutes)}</span></span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-500 border-b">
                    <tr>
                      <th className="px-5 py-3 text-left">担当者</th>
                      {hasDivisions && <th className="px-4 py-3 text-left">所属</th>}
                      <th className="px-4 py-3 text-right">配分報酬合計</th>
                      <th className="px-4 py-3 text-right">業務時間合計</th>
                      <th className="px-4 py-3 text-right">時間単価</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredStaff.map(r => (
                      <tr key={r.user_name} className="hover:bg-gray-50">
                        <td className="px-5 py-3 font-semibold text-gray-800">{r.user_name}</td>
                        {hasDivisions && <td className="px-4 py-3 text-xs text-gray-500">{staffDivMap[staffKey(r.user_name)] || '—'}</td>}
                        <td className="px-4 py-3 text-right font-bold text-blue-700">
                          <button onClick={() => setFeeBreakStaff(r)} className="hover:underline">
                            {fmtFee(r.total_alloc)}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button onClick={() => setDetailStaffRow(r)}
                            className="font-mono text-blue-600 hover:underline text-sm">
                            {fmtMinutes(r.total_minutes)}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right text-green-700 font-bold">{fmtRate(r.total_alloc, r.total_minutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-gray-50 border-t-2 border-gray-200">
                    <tr>
                      <td className="px-5 py-3 font-bold text-gray-700" colSpan={hasDivisions ? 2 : 1}>
                        {filterDivision ? `${filterDivision} 合計` : '合計'}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-blue-800">{fmtFee(filteredStaff.reduce((s, r) => s + r.total_alloc, 0))}</td>
                      <td className="px-4 py-3 text-right font-bold text-gray-700 font-mono">{fmtMinutes(filteredStaff.reduce((s, r) => s + r.total_minutes, 0))}</td>
                      <td className="px-4 py-3"></td>
                    </tr>
                  </tfoot>
                </table>
              </>
            )
          })()}
        </div>
      ) : (
        /* ── 顧問先別 ── */
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <div className="px-5 py-3 border-b bg-gray-50 text-xs text-gray-500 font-medium">
            顧問先別実績（{year}年{month}月）
          </div>
          {clientRows.length === 0 ? (
            <div className="text-center py-12 text-gray-400">データがありません</div>
          ) : filteredClientRows.length === 0 ? (
            <div className="text-center py-12 text-gray-400">「{clientSearch}」に一致する顧問先はありません</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 border-b">
                  <tr>
                    <th className="px-4 py-3 text-left min-w-[160px]">顧客名</th>
                    <th className="px-3 py-3 text-right w-28">月次報酬</th>
                    <th className="px-3 py-3 text-right w-24">業務時間</th>
                    <th className="px-3 py-3 text-right w-28">時間単価</th>
                    <th className="px-3 py-3 text-left">担当者別配分</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredClientRows.map(r => {
                    const hourly = r.total_minutes > 0 && r.monthly_fee > 0
                      ? r.monthly_fee / (r.total_minutes / 60) : 0
                    const isLow = hourly > 0 && hourly < 3000
                    return (
                      <tr key={r.client_code} className="hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-800">{r.client_name}</div>
                          <div className="text-xs text-gray-400 font-mono">{r.client_code}</div>
                        </td>
                        <td className="px-3 py-3 text-right text-gray-700">
                          {r.monthly_fee > 0 ? Math.round(r.monthly_fee).toLocaleString('ja-JP') + '円' : <span className="text-gray-300">未入力</span>}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button onClick={() => setDetailRow(r)}
                            className="font-mono text-blue-600 hover:underline text-sm">
                            {fmtMinutes(r.total_minutes)}
                          </button>
                        </td>
                        <td className={`px-3 py-3 text-right font-bold ${isLow ? 'text-red-600' : hourly >= 5000 ? 'text-green-600' : 'text-gray-700'}`}>
                          {fmtRate(r.monthly_fee, r.total_minutes)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(r.staff_alloc).map(([user, alloc]) => (
                              <span key={user} className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full whitespace-nowrap">
                                {user}：{Math.round(alloc).toLocaleString()}円
                              </span>
                            ))}
                            {Object.keys(r.staff_alloc).length === 0 && r.total_minutes > 0 && (
                              <span className="text-xs text-gray-400">報酬未入力</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="bg-gray-50 border-t-2 border-gray-200">
                  <tr>
                    <td className="px-4 py-2 font-bold text-gray-700 text-xs">
                      {clientSearch.trim() ? `絞り込み結果の合計（${filteredClientRows.length}社）` : `合計（${filteredClientRows.length}社）`}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-gray-700">{Math.round(filteredFee).toLocaleString('ja-JP')}円</td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-gray-700">{fmtMinutes(filteredMinutes)}</td>
                    <td className="px-3 py-2 text-right font-bold text-gray-700">{fmtRate(filteredFee, filteredMinutes)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
