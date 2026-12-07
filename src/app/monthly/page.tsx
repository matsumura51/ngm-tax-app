'use client'

import { useEffect, useState, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { MonthlyProgress, Client, TaxSchedule } from '@/lib/types'
import { Search, X, RefreshCw, Calendar } from 'lucide-react'
import { staffKey } from '@/lib/staffName'
import StaffSelect from '@/components/StaffSelect'

// 進捗グラフのマスの担当者として、完了日を入力した時点の担当者を記録する。
// 日付を消せば消去。画面で選び直した場合はその人。日付が変わらなければ記録済みの人のまま。それ以外は今の担当者
function decideStaff(newDate: string | null | undefined, oldDate: string | null | undefined,
  oldStaff: string | null | undefined, chosen: string | null | undefined, current: string | null | undefined): string | null {
  if (!newDate) return null
  if (chosen && chosen !== (oldStaff || '')) return chosen
  if (newDate === oldDate && oldStaff) return oldStaff
  return current || null
}

const MONTHS = ['1','2','3','4','5','6','7','8','9','10','11','12']
const MONTHLY_FIELDS = [
  { key: 'monthly_contact',    label: '連絡',    type: 'date' },
  { key: 'monthly_material',   label: '資料収集', type: 'date' },
  { key: 'monthly_input',      label: '入力',    type: 'date' },
  { key: 'monthly_completion', label: '月次完成', type: 'date' },
  { key: 'monthly_report',     label: '報告',    type: 'date' },
  { key: 'monthly_fee',        label: '報酬',    type: 'text' },
]
// 特定の月にだけ表示する追加報酬（1月＝年末調整、決算月＝決算報酬）
const EXTRA_FEE_KEYS = ['monthly_fee_yearend', 'monthly_fee_settlement'] as const
function extraFeeFieldsFor(client: Client, month: number): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = []
  if (month === 1) out.push({ key: 'monthly_fee_yearend', label: '年末調整' })
  if (client.fiscal_month && month === client.fiscal_month) out.push({ key: 'monthly_fee_settlement', label: '決算報酬' })
  return out
}
type ActiveTab = '月次進捗' | '税務情報' | '決算業務'

// 年4桁→月へ、月2桁→日へ自動移動するカスタム日付入力
function DatePartInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const parsed = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const [ly, setLy] = useState(parsed ? parsed[1] : '')
  const [lm, setLm] = useState(parsed ? parsed[2] : '')
  const [ld, setLd] = useState(parsed ? parsed[3] : '')
  const mRef = useRef<HTMLInputElement>(null)
  const dRef = useRef<HTMLInputElement>(null)
  const nativeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const p = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (p) { setLy(p[1]); setLm(p[2]); setLd(p[3]) }
    else if (!value) { setLy(''); setLm(''); setLd('') }
  }, [value])

  function emit(ny: string, nm: string, nd: string) {
    if (ny.length === 4 && nm.length >= 1 && nd.length >= 1) {
      onChange(`${ny}-${nm.padStart(2, '0')}-${nd.padStart(2, '0')}`)
    } else if (!ny && !nm && !nd) {
      onChange('')
    }
  }

  const seg = 'text-center border border-gray-300 rounded px-1 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500'
  return (
    <div className="flex items-center gap-1 flex-1">
      <input type="text" inputMode="numeric" placeholder="YYYY" maxLength={4} value={ly}
        onChange={e => {
          const v = e.target.value.replace(/\D/g, '').slice(0, 4)
          setLy(v); emit(v, lm, ld)
          if (v.length === 4) mRef.current?.focus()
        }}
        className={`${seg} w-16`} />
      <span className="text-gray-400 text-sm">/</span>
      <input ref={mRef} type="text" inputMode="numeric" placeholder="MM" maxLength={2} value={lm}
        onChange={e => {
          const v = e.target.value.replace(/\D/g, '').slice(0, 2)
          setLm(v); emit(ly, v, ld)
          if (v.length === 2) dRef.current?.focus()
        }}
        className={`${seg} w-10`} />
      <span className="text-gray-400 text-sm">/</span>
      <input ref={dRef} type="text" inputMode="numeric" placeholder="DD" maxLength={2} value={ld}
        onChange={e => {
          const v = e.target.value.replace(/\D/g, '').slice(0, 2)
          setLd(v)
          if (v.length === 2) emit(ly, lm, v)
        }}
        onBlur={() => { if (ld.length >= 1) emit(ly, lm, ld) }}
        className={`${seg} w-10`} />
      {/* 非表示のネイティブ date input — カレンダーアイコンクリックで開く */}
      <input ref={nativeRef} type="date" value={value || ''} tabIndex={-1}
        onChange={e => onChange(e.target.value)}
        className="sr-only" />
      <button type="button" onClick={() => (nativeRef.current as HTMLInputElement & { showPicker?: () => void })?.showPicker?.()}
        className="text-gray-400 hover:text-blue-500 shrink-0 ml-1">
        <Calendar size={14} />
      </button>
    </div>
  )
}

// 役員変更：YYYY/MM で入力（年4桁→月へ自動移動）。「なし」「不明」はボタンで入力。値は "YYYY/MM" 形式で保存
function DirectorChangeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const parsed = value?.match(/^(\d{4})[/-](\d{1,2})/)
  const [ly, setLy] = useState(parsed ? parsed[1] : '')
  const [lm, setLm] = useState(parsed ? parsed[2].padStart(2, '0') : '')
  const mRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const p = value?.match(/^(\d{4})[/-](\d{1,2})/)
    if (p) { setLy(p[1]); setLm(p[2].padStart(2, '0')) }
    else { setLy(''); setLm('') }
  }, [value])

  function emit(ny: string, nm: string) {
    const n = parseInt(nm, 10)
    if (ny.length === 4 && nm.length === 2 && n >= 1 && n <= 12) onChange(`${ny}/${nm}`)
    else if (!ny && !nm) onChange('')
  }

  // 年月以外の既存の値（「なし」「R14年9月」など）
  const textValue = value && !parsed ? value : ''
  const seg = 'text-center border border-gray-300 rounded px-1 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500'
  const btn = (v: string) => `text-xs px-2 py-1 rounded border shrink-0 ${value === v ? 'bg-purple-600 text-white border-purple-600' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`
  return (
    <div className="flex-1">
      <div className="flex items-center gap-1">
        <input type="text" inputMode="numeric" placeholder="YYYY" maxLength={4} value={ly}
          onChange={e => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 4)
            setLy(v); emit(v, lm)
            if (v.length === 4) mRef.current?.focus()
          }}
          className={`${seg} w-16`} />
        <span className="text-gray-400 text-sm">/</span>
        <input ref={mRef} type="text" inputMode="numeric" placeholder="MM" maxLength={2} value={lm}
          onChange={e => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 2)
            setLm(v)
            // 2桁揃うまでは確定しない（「1」だけで「01」になると10〜12月が入力できないため）
            if (v.length === 2) emit(ly, v)
          }}
          onBlur={() => { if (lm.length === 1) { const v = lm.padStart(2, '0'); setLm(v); emit(ly, v) } }}
          className={`${seg} w-10`} />
        <button type="button" onClick={() => onChange(value === 'なし' ? '' : 'なし')} className={`${btn('なし')} ml-2`}>なし</button>
        <button type="button" onClick={() => onChange(value === '不明' ? '' : '不明')} className={btn('不明')}>不明</button>
      </div>
      {textValue && textValue !== 'なし' && textValue !== '不明' && (
        <p className="text-xs text-gray-500 mt-1">現在の入力：{textValue}（年月で入力し直すと置き換わります）</p>
      )}
    </div>
  )
}

// "YYYY-MM-DD" → "M/D" for table display; pass-through other formats
function fmtDate(s: string | null | undefined): string {
  if (!s) return ''
  const m = s.match(/^\d{4}-(\d{2})-(\d{2})$/)
  if (m) return `${parseInt(m[1])}/${parseInt(m[2])}`
  return s
}

// "M/D" or "YYYY-MM-DD" → "YYYY-MM-DD" (for date input value)
function toIso(s: string | null | undefined): string {
  if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const parts = s.split('/')
  if (parts.length === 2) {
    const m = parts[0].padStart(2, '0')
    const d = parts[1].padStart(2, '0')
    return `${new Date().getFullYear()}-${m}-${d}`
  }
  return ''
}

function fmtFee(s: string | null | undefined): string {
  if (!s) return ''
  const n = parseInt(s.replace(/,/g, ''), 10)
  return isNaN(n) ? '' : n.toLocaleString('ja-JP')
}

const inp = 'w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500'

const SETTLE_PAYMENT_METHODS = ['ダイレクト納付', '納付書', '振替納税', '予納', 'その他']
const DIRECT_DEBIT_STATUS = ['未登録', '申請中', '登録済み']

const SETTLE_FIELDS: { key: string; label: string; placeholder?: string; type?: string; options?: string[] }[] = [
  { key: 'settle_consumption_judged', label: '消費税判定',           placeholder: '例: 課税／免税' },
  { key: 'settle_materials',          label: '資料収集',              type: 'date' },
  { key: 'settle_return_prepared',    label: '申告書作成',            type: 'date' },
  { key: 'settle_contact',            label: '連絡',                  type: 'date' },
  { key: 'settle_filed',              label: '電子申告',              type: 'date' },
  { key: 'settle_payment_method',     label: '納付方法',              type: 'select', options: SETTLE_PAYMENT_METHODS },
  { key: 'settle_payment',            label: '納付日',                type: 'date' },
  { key: 'direct_debit_national',     label: '国税ダイレクト納付',     type: 'select', options: DIRECT_DEBIT_STATUS },
  { key: 'direct_debit_local',        label: '地方税ダイレクト納付',   type: 'select', options: DIRECT_DEBIT_STATUS },
  { key: 'direct_debit_account',      label: '登録口座',              placeholder: '例: ○○銀行○○支店 普通1234567' },
  { key: 'settle_return_docs',        label: '返却書類',               type: 'checkbox' },
  { key: 'director_change',           label: '役員変更',              type: 'yearmonth' },
]
const SETTLE_TAX_FIELDS = [
  { key: 'settle_corp_tax_amount',        label: '法人税確定額' },
  { key: 'settle_con_tax_amount',         label: '消費税確定額' },
  { key: 'settle_con_tax_installments',   label: '消費税中間回数' },
  { key: 'settle_next_corp_interim',      label: '来期法人税中間' },
  { key: 'settle_next_con_interim',       label: '来期消費税中間' },
]
const CON_INSTALLMENT_OPTIONS = [
  { value: '0',  label: '0回（中間申告不要）' },
  { value: '1',  label: '年1回' },
  { value: '3',  label: '年3回' },
  { value: '11', label: '年11回' },
]

function calcInterim(amountStr: string | null | undefined): string {
  if (!amountStr) return ''
  const n = parseInt(amountStr.replace(/[^0-9]/g, ''), 10)
  if (isNaN(n) || n === 0) return ''
  return Math.floor(n / 2).toLocaleString('ja-JP') + '円'
}
function calcConInterimDetail(amountStr: string | null | undefined, installments: string | null | undefined): { perAmount: string; count: number } | null {
  if (!amountStr || !installments || installments === '0' || installments === '') return null
  const n = parseInt(amountStr.replace(/[^0-9]/g, ''), 10)
  if (isNaN(n) || n === 0) return null
  const count = parseInt(installments, 10)
  if (isNaN(count) || count === 0) return null
  // 年1回: 確定額÷2、年3回: 確定額÷4、年11回: 確定額÷12
  const divisor = count === 1 ? 2 : count === 3 ? 4 : 12
  return { perAmount: Math.floor(n / divisor).toLocaleString('ja-JP') + '円', count }
}
function fmtAmount(s: string | null | undefined): string {
  if (!s) return ''
  const n = parseInt(s.replace(/[^0-9]/g, ''), 10)
  return isNaN(n) ? '' : n.toLocaleString('ja-JP') + '円'
}

// ヘッダー背景色
const H1 = 'bg-[#5c3ea8]'
const H2 = 'bg-[#7b52c4]'
// スティッキー高さ: 1行目 py-2 + 11px font ≈ 32px
const TOP2 = 'top-8'

function MonthlyContent() {
  const searchParams = useSearchParams()
  const [clients, setClients] = useState<Client[]>([])
  const [progressMap, setProgressMap] = useState<Record<string, MonthlyProgress>>({})
  const [loading, setLoading] = useState(true)
  const [year, setYear] = useState(new Date().getFullYear())
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<ActiveTab>('月次進捗')
  const [highlightClientId, setHighlightClientId] = useState<string | null>(null)
  const highlightRef = useRef<HTMLTableRowElement | null>(null)
  const [saving, setSaving] = useState(false)

  const [monthModal, setMonthModal] = useState<{ client: Client; month: number } | null>(null)
  const [monthDates, setMonthDates] = useState<Record<string, string>>({})
  const [monthRangeEnd, setMonthRangeEnd] = useState<number | null>(null)
  const [monthRangeFields, setMonthRangeFields] = useState<Set<string>>(new Set(MONTHLY_FIELDS.map(f => f.key)))
  const [settleModal, setSettleModal] = useState<Client | null>(null)
  const [settleForm, setSettleForm] = useState<Record<string, string>>({})
  const [taxSchedules, setTaxSchedules] = useState<TaxSchedule[]>([])
  const [scheduleInfo, setScheduleInfo] = useState<{ imported_at: string | null; count: number } | null>(null)
  const [importing, setImporting] = useState(false)
  const [sheets, setSheets] = useState<{ name: string }[]>([])
  const [selectedSheet, setSelectedSheet] = useState('6月')
  const [filterStaff, setFilterStaff] = useState('')
  const [filterDivision, setFilterDivision] = useState('')
  const [filterFiscalMonth, setFilterFiscalMonth] = useState('')
  const [editingCell, setEditingCell] = useState<{ id: string; field: string; value: string } | null>(null)
  const [filterTaxMonth, setFilterTaxMonth] = useState('')
  const [allUsers, setAllUsers] = useState<{ name: string; division: string | null; leave_date?: string | null }[]>([])
  // 退職者（退社日あり）の名前。主担当が退職者のままの顧問先は、完了日を入れるとき担当者を選んでもらう
  const retiredKeys = new Set(allUsers.filter(u => u.leave_date).map(u => staffKey(u.name)))
  const activeStaff = (...names: (string | null | undefined)[]): string | null => {
    for (const n of names) if (n && !retiredKeys.has(staffKey(n))) return n
    return null
  }
  const isRetired = (n: string | null | undefined) => !!n && retiredKeys.has(staffKey(n))
  const staffLabel = (n: string | null | undefined) => isRetired(n) ? `担当者を選んでください（${n}は退職）` : `担当：${n || '未設定'}`
  const staffSelectCls = (needPick: boolean) => `border rounded px-1 py-1 text-xs max-w-[9rem] ${needPick ? 'border-red-400 bg-red-50 text-red-600' : 'border-gray-300 text-gray-600'}`
  const [filterHasAmount, setFilterHasAmount] = useState(false)
  const isFirstLoad = useRef(true)

  const SHEET_ID = '1dopOS5hjcHsyk9-mWvTKYGWNQAFuPBaoF0rMjuptMhc'

  const _urlTab = searchParams.get('tab')
  const _urlHighlight = searchParams.get('highlight')
  const _urlSearch = searchParams.get('search')

  // URLパラムでタブ切替・行ハイライト・検索（文字列値を依存配列にして確実に再実行）
  useEffect(() => {
    if (_urlTab && ['月次進捗', '税務情報', '決算業務'].includes(_urlTab)) setActiveTab(_urlTab as ActiveTab)
    if (_urlHighlight) setHighlightClientId(_urlHighlight)
    if (_urlSearch) setSearch(_urlSearch)
  }, [_urlTab, _urlHighlight, _urlSearch])

  // ローディング完了後にスクロール＋モーダル自動オープン
  useEffect(() => {
    if (!loading && highlightClientId) {
      setTimeout(() => {
        if (highlightRef.current) {
          highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
        // 決算業務タブでは入力モーダルを自動で開く
        if (activeTab === '決算業務') {
          const c = clients.find(cl => cl.id === highlightClientId)
          if (c) openSettleModal(c)
        }
        // ハイライトを3秒後に消す
        setTimeout(() => setHighlightClientId(null), 3000)
      }, 200)
    }
  }, [loading, highlightClientId])

  useEffect(() => { load() }, [year])

  async function load() {
    setLoading(true)
    const supabase = createClient()
    const [{ data: clientsData }, { data: usersData }, progressRes, authResult] = await Promise.all([
      supabase.from('clients').select('*').is('contract_end_date', null).eq('show_in_monthly', true).order('code'),
      supabase.from('users').select('name, division, leave_date').order('name'),
      fetch(`/api/monthly-progress/list?year=${year}`),
      supabase.auth.getUser(),
    ])
    const progressData: MonthlyProgress[] = progressRes.ok ? await progressRes.json() : []
    setClients((clientsData || []).sort((a, b) => {
      // 1〜12月順、個人(0)・未設定(null)は末尾、同一決算月内はコード順
      const fa = !a.fiscal_month ? 13 : a.fiscal_month
      const fb = !b.fiscal_month ? 13 : b.fiscal_month
      if (fa !== fb) return fa - fb
      return a.code.localeCompare(b.code)
    }))
    setAllUsers(usersData || [])
    // 初回ロード時のみデフォルトフィルターを設定
    // highlight パラメータあり（リンク経由）の場合は全社表示にする
    if (isFirstLoad.current) {
      isFirstLoad.current = false
      if (!_urlHighlight && !_urlSearch) {
        const currentUser = authResult.data.user
        if (currentUser) {
          const { data: me } = await supabase.from('users').select('name').eq('id', currentUser.id).maybeSingle()
          if (me?.name) setFilterStaff(me.name)
        }
      }
    }
    const map: Record<string, MonthlyProgress> = {}
    for (const p of progressData) map[p.client_code] = p
    setProgressMap(map)
    setLoading(false)
  }

  useEffect(() => {
    if (activeTab === '税務情報') {
      loadTaxSchedules()
      loadSheets()
    }
  }, [activeTab, year])

  async function loadTaxSchedules(y = year) {
    const supabase = createClient()
    const { data } = await supabase.from('tax_schedules')
      .select('*').eq('year', y).order('month').order('client_name')
    setTaxSchedules(data || [])
    if (data && data.length > 0) {
      setScheduleInfo({ imported_at: data[0].imported_at, count: data.length })
    } else {
      setScheduleInfo(null)
    }
  }

  async function loadSheets() {
    try {
      const res = await fetch('/api/tax-schedules/sheets')
      const json = await res.json()
      const parsed: { name: string }[] = json.sheets || []
      if (parsed.length > 0) {
        setSheets(parsed)
        if (!parsed.find(s => s.name === selectedSheet)) setSelectedSheet(parsed[0].name)
      } else {
        setSheets([{ name: '6月' }])
      }
    } catch {
      setSheets([{ name: '6月' }])
    }
  }

  async function importFromSheet() {
    setImporting(true)
    try {
      const gvizUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(selectedSheet)}`
      const csvRes = await fetch(gvizUrl)
      if (!csvRes.ok) throw new Error(`スプレッドシート取得エラー: HTTP ${csvRes.status}`)
      const csvText = await csvRes.text()
      const res = await fetch('/api/tax-schedules/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv: csvText }),
      })
      const json = await res.json()
      if (!res.ok) {
        alert(`読み込みエラー: ${json.error}\n\n先頭3行:\n${JSON.stringify(json.debugRows, null, 2)}`)
        return
      }
      await loadTaxSchedules(json.year)
      alert(`${json.year}年${json.month}月分 ${json.count}件を読み込みました（新規${json.inserted}件・更新${json.updated}件、入力済みの確認状況等は保持されます）`)
    } catch (e) {
      alert('エラー: ' + String(e))
    } finally {
      setImporting(false)
    }
  }

  function saveCell() {
    if (!editingCell) return
    const { id, field, value } = editingCell
    setEditingCell(null)
    setTaxSchedules(prev => prev.map(s => s.id === id ? { ...s, [field]: value || null } : s))
    fetch('/api/tax-schedules/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, field, value: value || null }),
    })
  }

  function edCell(s: TaxSchedule, field: 'payment_method' | 'send_date' | 'payment_date' | 'contact_date' | 'confirmation', extraClass = '') {
    const isEditing = editingCell?.id === s.id && editingCell?.field === field
    const val = (s[field] as string | null) || ''
    if (isEditing) {
      if (field === 'payment_method') {
        const sid = s.id
        return (
          <select
            autoFocus
            value={editingCell!.value}
            onChange={e => {
              const v = e.target.value
              setEditingCell(null)
              setTaxSchedules(prev => prev.map(ts => ts.id === sid ? { ...ts, payment_method: v || null } : ts))
              fetch('/api/tax-schedules/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: sid, field: 'payment_method', value: v || null }),
              })
            }}
            onBlur={() => setEditingCell(null)}
            onKeyDown={e => { if (e.key === 'Escape') setEditingCell(null) }}
            className="w-full px-1 py-0.5 text-[11px] border border-blue-400 rounded focus:outline-none bg-white"
          >
            <option value="">-</option>
            <option value="ダイレクト納付">ダイレクト納付</option>
            <option value="振替納税">振替納税</option>
            <option value="納付書">納付書</option>
            <option value="予納">予納</option>
            <option value="その他">その他</option>
          </select>
        )
      }
      return (
        <input
          autoFocus
          value={editingCell!.value}
          onChange={e => setEditingCell(c => c ? { ...c, value: e.target.value } : null)}
          onBlur={saveCell}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveCell() } else if (e.key === 'Escape') setEditingCell(null) }}
          className="w-full px-1 py-0.5 text-[11px] border border-blue-400 rounded focus:outline-none"
          style={{ minWidth: '60px' }}
        />
      )
    }
    return (
      <span
        onClick={() => setEditingCell({ id: s.id, field, value: val })}
        className={`block w-full min-h-[1.2em] cursor-pointer ${extraClass}`}
      >
        {val}
      </span>
    )
  }

  function prog(code: string): MonthlyProgress | null { return progressMap[code] || null }

  async function ensureProgress(client: Client): Promise<MonthlyProgress | null> {
    const existing = progressMap[client.code]
    if (existing) return existing
    const res = await fetch('/api/monthly-progress/ensure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: client.id, client_code: client.code, client_name: client.name,
        year, fiscal_month: client.fiscal_month, industry: client.industry,
        consumption_tax: client.consumption_tax, withholding_tax: client.withholding_tax,
        invoice_registered: client.invoice_registered, primary_staff: client.primary_staff,
      }),
    })
    const data = await res.json()
    if (!res.ok) return null
    setProgressMap(prev => ({ ...prev, [client.code]: data }))
    return data
  }

  function openMonthModal(client: Client, month: number) {
    const p = prog(client.code)
    const dates: Record<string, string> = {}
    for (const f of MONTHLY_FIELDS) {
      const val = p?.[f.key as keyof MonthlyProgress] as Record<string, string | null> | undefined
      dates[f.key] = val?.[String(month)] || ''
    }
    for (const key of EXTRA_FEE_KEYS) {
      const val = p?.[key as keyof MonthlyProgress] as Record<string, string | null> | undefined
      dates[key] = val?.[String(month)] || ''
    }
    dates.monthly_payroll = p?.monthly_payroll?.[String(month)] || ''
    dates.monthly_completion_staff = p?.monthly_completion_staff?.[String(month)] || ''
    dates.monthly_payroll_staff = p?.monthly_payroll_staff?.[String(month)] || ''
    setMonthDates(dates)
    setMonthRangeEnd(null)
    setMonthRangeFields(new Set(MONTHLY_FIELDS.map(f => f.key)))
    setMonthModal({ client, month })
  }

  function copyPrevMonth() {
    if (!monthModal) return
    const { client, month } = monthModal
    if (month <= 1) return
    const p = prog(client.code)
    const prevMonth = month - 1
    const dates: Record<string, string> = {}
    for (const f of MONTHLY_FIELDS) {
      const val = p?.[f.key as keyof MonthlyProgress] as Record<string, string | null> | undefined
      dates[f.key] = val?.[String(prevMonth)] || ''
    }
    dates.monthly_completion_staff = monthDates.monthly_completion_staff || ''
    dates.monthly_payroll_staff = monthDates.monthly_payroll_staff || ''
    setMonthDates(dates)
  }

  async function saveMonthModal(openNext = false) {
    if (!monthModal) return
    setSaving(true)
    const { client, month } = monthModal
    const endMonth = monthRangeEnd ?? month
    const fromMonth = Math.min(month, endMonth)
    const toMonth = Math.max(month, endMonth)
    let p = prog(client.code)
    if (!p) p = await ensureProgress(client)
    if (!p) { setSaving(false); return }
    const isRange = toMonth > fromMonth
    const updates: Record<string, Record<string, string | null>> = {}
    for (const f of MONTHLY_FIELDS) {
      const existing = (p[f.key as keyof MonthlyProgress] as Record<string, string | null>) || {}
      const patch: Record<string, string | null> = { ...existing }
      if (isRange && monthRangeFields.has(f.key)) {
        // 選択された項目 → 範囲内の全月に適用
        for (let m = fromMonth; m <= toMonth; m++) patch[String(m)] = monthDates[f.key] || null
      } else if (!isRange || !monthRangeFields.has(f.key)) {
        // 単月 or 未選択項目 → 開始月のみ更新
        patch[String(fromMonth)] = monthDates[f.key] || null
      }
      updates[f.key] = patch
    }
    // 追加報酬（年末調整・決算報酬）は範囲適用の対象外。開始月のみ更新
    for (const key of EXTRA_FEE_KEYS) {
      const existing = (p[key as keyof MonthlyProgress] as Record<string, string | null>) || {}
      updates[key] = { ...existing, [String(fromMonth)]: monthDates[key] || null }
    }
    // 給与計算完了日（顧客カルテで「給与計算あり」の顧問先のみ）。範囲適用の対象外で開始月のみ更新
    if (client.include_payroll) {
      updates.monthly_payroll = { ...(p.monthly_payroll || {}), [String(fromMonth)]: monthDates.monthly_payroll || null }
    }
    // 進捗グラフ用：月次完成・給与計算完了を入力した時点の担当者を記録
    const compStaff: Record<string, string | null> = { ...(p.monthly_completion_staff || {}) }
    for (let m = fromMonth; m <= toMonth; m++) {
      const k = String(m)
      compStaff[k] = decideStaff(updates.monthly_completion?.[k], p.monthly_completion?.[k], p.monthly_completion_staff?.[k],
        m === fromMonth ? monthDates.monthly_completion_staff : null,
        activeStaff(client.primary_staff, monthDates.monthly_completion_staff))
    }
    updates.monthly_completion_staff = compStaff
    if (client.include_payroll) {
      const k = String(fromMonth)
      updates.monthly_payroll_staff = { ...(p.monthly_payroll_staff || {}), [k]: decideStaff(updates.monthly_payroll?.[k], p.monthly_payroll?.[k],
        p.monthly_payroll_staff?.[k], monthDates.monthly_payroll_staff, activeStaff(client.payroll_staff || client.primary_staff)) }
    }
    // 主担当が退職者のままで担当者を選んでいない場合は保存しない（退職者の名前でマスが付かないように）
    const missing: string[] = []
    for (let m = fromMonth; m <= toMonth; m++) if (updates.monthly_completion?.[String(m)] && !compStaff[String(m)]) { missing.push('月次完成'); break }
    if (client.include_payroll && updates.monthly_payroll?.[String(fromMonth)] && !updates.monthly_payroll_staff?.[String(fromMonth)]) missing.push('給与計算')
    if (missing.length > 0) {
      alert(`主担当（${client.payroll_staff && missing[0] === '給与計算' ? client.payroll_staff : client.primary_staff}）は退職しています。\n${missing.join('・')}の日付の横で、処理した担当者を選んでください。`)
      setSaving(false)
      return
    }
    const res = await fetch('/api/monthly-progress/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: p.id, updates }),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      alert(`保存エラー: ${err.error || res.status}`)
      setSaving(false)
      return
    }
    const newP = { ...p!, ...updates }
    setProgressMap(prev => ({ ...prev, [client.code]: newP }))
    setSaving(false)
    if (openNext && toMonth < 12) {
      const nextMonth = toMonth + 1
      const dates: Record<string, string> = {}
      for (const f of MONTHLY_FIELDS) {
        const val = newP[f.key as keyof MonthlyProgress] as Record<string, string | null> | undefined
        dates[f.key] = val?.[String(nextMonth)] || ''
      }
      for (const key of EXTRA_FEE_KEYS) {
        const val = newP[key as keyof MonthlyProgress] as Record<string, string | null> | undefined
        dates[key] = val?.[String(nextMonth)] || ''
      }
      dates.monthly_payroll = newP.monthly_payroll?.[String(nextMonth)] || ''
      dates.monthly_completion_staff = newP.monthly_completion_staff?.[String(nextMonth)] || ''
      dates.monthly_payroll_staff = newP.monthly_payroll_staff?.[String(nextMonth)] || ''
      setMonthDates(dates)
      setMonthRangeEnd(null)
      setMonthRangeFields(new Set(MONTHLY_FIELDS.map(f => f.key)))
      setMonthModal({ client, month: nextMonth })
    } else {
      setMonthModal(null)
    }
  }

  function openSettleModal(client: Client) {
    const p = prog(client.code)
    const form: Record<string, string> = {}
    for (const f of [...SETTLE_FIELDS, ...SETTLE_TAX_FIELDS]) form[f.key] = (p?.[f.key as keyof MonthlyProgress] as string | null) || ''
    form.settle_return_prepared_staff = p?.settle_return_prepared_staff || ''
    setSettleForm(form)
    setSettleModal(client)
  }

  async function saveSettleModal() {
    if (!settleModal) return
    setSaving(true)
    let p = prog(settleModal.code)
    if (!p) p = await ensureProgress(settleModal)
    if (!p) { setSaving(false); return }
    const updates: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(settleForm)) updates[k] = v || null
    // 進捗グラフの決算一覧用：申告書作成を入力した時点の主担当を記録
    updates.settle_return_prepared_staff = decideStaff(updates.settle_return_prepared, p.settle_return_prepared,
      p.settle_return_prepared_staff, settleForm.settle_return_prepared_staff, activeStaff(settleModal.primary_staff))
    if (updates.settle_return_prepared && !updates.settle_return_prepared_staff) {
      alert(`主担当（${settleModal.primary_staff}）は退職しています。\n申告書作成の日付の横で、処理した担当者を選んでください。`)
      setSaving(false)
      return
    }
    const res = await fetch('/api/monthly-progress/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: p.id, updates }),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      alert(`保存エラー: ${err.error || res.status}`)
      setSaving(false)
      return
    }
    setProgressMap(prev => ({ ...prev, [settleModal.code]: { ...p!, ...updates } }))

    // 2026年7月決算以降は月次進捗の決算業務から予定納税を自動生成
    const progYear = p.year
    const fm = settleModal.fiscal_month
    const isAutoTarget = fm !== null && fm !== 0 &&
      (progYear > 2026 || (progYear === 2026 && fm >= 7))

    if (isAutoTarget) {
      const merged = { ...p, ...updates }
      const corpAmt = merged.settle_corp_tax_amount as string | null
      const conAmt = merged.settle_con_tax_amount as string | null
      const conCount = merged.settle_con_tax_installments as string | null
      const nextCorp = merged.settle_next_corp_interim as string | null
      const nextCon = merged.settle_next_con_interim as string | null

      const rawMonth = fm + 6
      const taxMonth = rawMonth > 12 ? rawMonth - 12 : rawMonth
      const taxYear = rawMonth > 12 ? progYear + 1 : progYear

      type TaxRow = { tax_type: string; amount: string; installment: string }
      const toInsert: TaxRow[] = []

      if (nextCorp) {
        const interim = parseInt(nextCorp.replace(/[^0-9]/g, ''), 10)
        if (!isNaN(interim) && interim > 0) {
          toInsert.push({ tax_type: '法人税中間', amount: interim.toLocaleString('ja-JP') + '円', installment: '年1回' })
        }
      }
      if (nextCon && conCount && conCount !== '0') {
        const perAmount = parseInt(nextCon.replace(/[^0-9]/g, ''), 10)
        const count = parseInt(conCount, 10)
        if (!isNaN(perAmount) && perAmount > 0 && !isNaN(count) && count > 0) {
          toInsert.push({ tax_type: '消費税中間', amount: perAmount.toLocaleString('ja-JP') + '円', installment: `年${count}回` })
        }
      }

      // 同じ顧問先・月の法人税中間・消費税中間は、消して作り直さずに税目ごとに更新する。
      // 金額・回数が同じならダッシュボードで入力した納付方法・送付日等はそのまま。変わったら空に戻す（送り直しに気づけるように）
      const supabase = createClient()
      const { data: existingRows } = await supabase.from('tax_schedules')
        .select('id, tax_type, amount, installment, payment_method, send_date, payment_date, contact_date, confirmation')
        .eq('matched_client_code', p.client_code)
        .eq('year', taxYear)
        .eq('month', taxMonth)
        .in('tax_type', ['法人税中間', '消費税中間'])
      const existing = existingRows || []
      const now = new Date().toISOString()
      const usedIds = new Set<string>()
      for (const t of toInsert) {
        const match = existing.find(e => e.tax_type === t.tax_type && !usedIds.has(e.id))
        if (match) {
          usedIds.add(match.id)
          if (match.amount === t.amount && match.installment === t.installment) continue
          await supabase.from('tax_schedules').update({
            amount: t.amount, installment: t.installment, deadline: `${taxMonth}月末`, source: 'settle', imported_at: now,
            payment_method: null, send_date: null, payment_date: null, contact_date: null, confirmation: null,
          }).eq('id', match.id)
        } else {
          await supabase.from('tax_schedules').insert({
            client_id: null,
            client_name: p!.client_name,
            matched_client_code: p!.client_code,
            year: taxYear,
            month: taxMonth,
            source: 'settle',
            deadline: `${taxMonth}月末`,
            tax_type: t.tax_type,
            amount: t.amount,
            installment: t.installment,
            payment_method: null,
            send_date: null,
            payment_date: null,
            confirmation: null,
            imported_at: now,
          })
        }
      }
      // 来期予定納税額を消した税目の行は、何も入力されていないものだけ削除（入力済みは残す）
      const staleIds = existing
        .filter(e => !usedIds.has(e.id))
        .filter(e => !e.payment_method && !e.send_date && !e.payment_date && !e.contact_date && !e.confirmation)
        .map(e => e.id)
      if (staleIds.length > 0) await supabase.from('tax_schedules').delete().in('id', staleIds)
    }

    setSaving(false)
    setSettleModal(null)
  }

  const divisionOptions = Array.from(new Set(allUsers.map(u => u.division).filter(Boolean))).sort() as string[]
  const staffInDivision = filterDivision ? new Set(allUsers.filter(u => u.division === filterDivision).map(u => staffKey(u.name))) : null
  const staffOptions = Array.from(new Map(clients.map(c => c.primary_staff?.trim()).filter((s): s is string => !!s).filter(s => !staffInDivision || staffInDivision.has(staffKey(s))).map(s => [staffKey(s), s] as const).reverse()).values()).sort()
  const fiscalOrder = (fm: number | null | undefined) =>
    fm === null || fm === undefined || fm === 0 ? 13 : fm

  const norm = (s: string) => s.normalize('NFKC').toLowerCase()
  const filtered = clients.filter(c => {
    if (search && !norm(c.name).includes(norm(search)) && !norm(c.code).includes(norm(search))) return false
    if (filterDivision && staffInDivision && !staffInDivision.has(staffKey(c.primary_staff))) return false
    if (filterStaff && staffKey(c.primary_staff) !== staffKey(filterStaff)) return false
    if (filterFiscalMonth !== '') {
      const fm = filterFiscalMonth === '個人' ? 0 : parseInt(filterFiscalMonth)
      if (c.fiscal_month !== fm) return false
    }
    return true
  }).sort((a, b) => {
    const fa = fiscalOrder(a.fiscal_month)
    const fb = fiscalOrder(b.fiscal_month)
    if (fa !== fb) return fa - fb
    return a.code.localeCompare(b.code)
  })
  const currentMonth = new Date().getMonth() + 1

  function getMonthVal(code: string, field: string, month: string, isDate: boolean): string {
    const p = prog(code)
    if (!p) return ''
    const obj = p[field as keyof MonthlyProgress] as Record<string, string | null> | undefined
    const v = obj?.[month] || ''
    if (isDate) return fmtDate(v)
    if (field === 'monthly_fee') return fmtFee(v)
    return v
  }

  // 共通スティッキーセルスタイル
  const thH1 = `sticky top-0 z-30 ${H1} text-white text-center whitespace-nowrap px-2 py-2 font-medium`
  const thH2 = `sticky ${TOP2} z-30 ${H2} text-white text-center whitespace-nowrap px-1 py-1.5 font-normal`
  const td = 'px-2 py-2 text-center text-gray-700 text-[11px]'

  function stickyCode(even: boolean) {
    return `sticky left-0 top-0 z-40 ${even ? 'bg-white' : 'bg-gray-50'} px-3 py-2 font-mono text-[11px] text-gray-600 whitespace-nowrap border-r border-gray-200`
  }
  function stickyName(even: boolean) {
    return `sticky left-20 top-0 z-40 ${even ? 'bg-white' : 'bg-gray-50'} px-3 py-2 font-medium text-[11px] text-gray-800 whitespace-nowrap border-r border-gray-200 max-w-[180px] truncate`
  }

  const tableContainer = 'bg-white rounded-xl shadow overflow-x-auto'
  const containerStyle = { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto' as const }

  return (
    <div className="p-6">
      <div className="mb-4">
        <h1 className="text-2xl font-bold text-gray-800 mb-1">月次進捗表</h1>
        <p className="text-xs text-gray-500 leading-relaxed">
          資料収集をした日は必ず入力して下さい。「入力」は入力が終わった日です。「月次完成」は所長チェックが終わりその訂正が終わった日です。「報告」は訪問または資料を郵送した日です。毎月の報酬も入力して下さい。
        </p>
      </div>
      <div className="flex items-center gap-4 mb-5">
        <select value={year} onChange={e => setYear(Number(e.target.value))}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm">
          {[2023, 2024, 2025, 2026, 2027].map(y => (
            <option key={y} value={y}>{y}年度</option>
          ))}
        </select>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input type="text" placeholder="顧客名・コードで検索" value={search}
            onChange={e => setSearch(e.target.value)}
            className="border border-gray-300 rounded-lg pl-9 pr-4 py-2 text-sm w-64" />
        </div>
        {divisionOptions.length > 0 && (
          <select value={filterDivision} onChange={e => { setFilterDivision(e.target.value); setFilterStaff('') }}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700">
            <option value="">所属（全チーム）</option>
            {divisionOptions.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        )}
        <select value={filterStaff} onChange={e => setFilterStaff(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700">
          <option value="">{filterDivision ? `${filterDivision}の全員` : '担当者（全員）'}</option>
          {staffOptions.map(s => <option key={s} value={s!}>{s}</option>)}
        </select>
        <select value={filterFiscalMonth} onChange={e => setFilterFiscalMonth(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-700">
          <option value="">決算月（全月）</option>
          <option value="個人">個人</option>
          {[1,2,3,4,5,6,7,8,9,10,11,12].map(m => <option key={m} value={String(m)}>{m}月</option>)}
        </select>
        {(filterStaff || filterFiscalMonth || filterDivision) && (
          <button onClick={() => { setFilterStaff(''); setFilterFiscalMonth(''); setFilterDivision('') }}
            className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
            <X size={14} />絞り込み解除
          </button>
        )}
        <span className="text-sm text-gray-500">{filtered.length}件</span>
      </div>

      <div className="flex border-b border-gray-200 mb-4 gap-1">
        {(['月次進捗', '税務情報', '決算業務'] as ActiveTab[]).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`px-5 py-2.5 text-sm font-medium rounded-t-lg border-b-2 transition ${
              activeTab === tab ? 'border-blue-600 text-blue-600 bg-blue-50' : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}>
            {tab}
          </button>
        ))}
      </div>

      {/* ===== 月次進捗 Tab ===== */}
      {activeTab === '月次進捗' && (
        <div className={tableContainer} style={containerStyle}>
          <table className="min-w-full border-collapse" style={{ fontSize: '11px' }}>
            <thead>
              {/* Row 1: 固定情報 + 月グループ */}
              <tr className={`${H1} text-white`}>
                <th className={`sticky left-0 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-20`} rowSpan={2}>顧客コード</th>
                <th className={`sticky left-20 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-44 border-r border-purple-600`} rowSpan={2}>顧客名</th>
                <th className={`${thH1} w-14`} rowSpan={2}>決算月</th>
                <th className={`${thH1} w-20 border-r border-purple-600`} rowSpan={2}>主担当</th>
                {MONTHS.map(m => (
                  <th key={m} colSpan={6}
                    className={`${thH1} border-l border-purple-600`}>
                    {m}月分
                  </th>
                ))}
              </tr>
              {/* Row 2: 各月の項目名 */}
              <tr className={`${H2} text-white`}>
                {MONTHS.map(m => (
                  MONTHLY_FIELDS.map(f => (
                    <th key={`${m}-${f.key}`}
                      className={`${thH2} min-w-[3rem] border-l border-purple-500`}>
                      {f.label}
                    </th>
                  ))
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={76} className="text-center py-8 text-gray-400">読み込み中...</td></tr>
              ) : filtered.map((c, ri) => {
                const even = ri % 2 === 0
                const p = prog(c.code)
                const isHL = c.id === highlightClientId
                return (
                  <tr key={c.id}
                    ref={isHL ? highlightRef : null}
                    className={isHL ? 'bg-orange-100 outline outline-2 outline-orange-400' : even ? 'bg-white' : 'bg-gray-50'}>
                    <td className={stickyCode(even)}>{c.code}</td>
                    <td className={stickyName(even)}><Link href={`/clients/${c.id}`} className="hover:text-blue-600 hover:underline" onClick={e => e.stopPropagation()}>{c.name}</Link></td>
                    <td className={td}>{c.fiscal_month === 0 ? '個人' : c.fiscal_month ? `${c.fiscal_month}月` : '-'}</td>
                    <td className={`${td} border-r border-gray-200`}>{c.primary_staff || p?.primary_staff || '-'}</td>
                    {MONTHS.map(m => (
                      MONTHLY_FIELDS.map((f, fi) => {
                        const val = getMonthVal(c.code, f.key, m, f.type === 'date')
                        const isFiscal = !!c.fiscal_month && parseInt(m) === c.fiscal_month
                        const isFee = f.key === 'monthly_fee'
                        const bgClass = isFiscal ? 'bg-blue-100' : ''
                        const extras = isFee ? extraFeeFieldsFor(c, parseInt(m)) : []
                        return (
                          <td key={`${m}-${f.key}`}
                            onClick={() => openMonthModal(c, parseInt(m))}
                            className={`px-1 py-2 text-center cursor-pointer hover:bg-blue-50 transition text-[11px] ${
                              fi === 0 ? (isFiscal ? 'border-l-2 border-blue-400' : 'border-l border-gray-200') : ''
                            } ${bgClass} ${isFee && val ? 'text-green-700 font-medium' : 'text-gray-700'}`}>
                            {val}
                            {f.key === 'monthly_completion' && p?.monthly_payroll?.[m] && (
                              <div className="text-[9px] text-pink-600 leading-tight font-normal">給与 {fmtDate(p.monthly_payroll[m])}</div>
                            )}
                            {extras.map(ef => {
                              const raw = (p?.[ef.key as keyof MonthlyProgress] as Record<string, string | null> | undefined)?.[m] || ''
                              const shown = fmtFee(raw)
                              return shown ? (
                                <div key={ef.key} className="text-[9px] text-purple-600 leading-tight font-normal">{ef.label} {shown}</div>
                              ) : null
                            })}
                          </td>
                        )
                      })
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ===== 税務情報 Tab ===== */}
      {activeTab === '税務情報' && (
        <div>
          {/* 予定納税額サマリー（当年度決算業務から来期を確認） */}
          {(() => {
            const rows = filtered.filter(c => {
              const p = prog(c.code)
              return p?.settle_corp_tax_amount || p?.settle_con_tax_amount || p?.settle_next_corp_interim || p?.settle_next_con_interim
            })
            if (rows.length === 0) return null
            return (
              <div className="mb-5">
                <h3 className="text-sm font-semibold text-gray-700 mb-2">
                  予定納税額プレビュー — {year}年度決算業務から来期（{year + 1}年）中間を確認
                </h3>
                <div className="bg-white rounded-xl shadow overflow-x-auto">
                  <table className="min-w-full border-collapse" style={{ fontSize: '11px' }}>
                    <thead>
                      <tr className={`${H1} text-white`}>
                        <th className={`sticky left-0 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-20`}>顧客コード</th>
                        <th className={`sticky left-20 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-44 border-r border-purple-600`}>顧客名</th>
                        <th className={thH1}>法人税<br/>確定額</th>
                        <th className={thH1}>来期法人税<br/>中間（年1回）</th>
                        <th className={`${thH1} border-l border-purple-600`}>消費税<br/>確定額</th>
                        <th className={thH1}>回数</th>
                        <th className={thH1}>来期消費税<br/>中間（1回分）</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rows.map((c, ri) => {
                        const p = prog(c.code)
                        const even = ri % 2 === 0
                        const bg = even ? 'bg-white' : 'bg-gray-50'
                        const corpInterim = fmtAmount(p?.settle_next_corp_interim)
                        const conInterim = fmtAmount(p?.settle_next_con_interim)
                        const conCount = p?.settle_con_tax_installments && p.settle_con_tax_installments !== '0'
                          ? `年${p.settle_con_tax_installments}回`
                          : p?.settle_con_tax_installments === '0' ? '不要' : ''
                        return (
                          <tr key={c.id} className={bg}>
                            <td className={stickyCode(even)}>{c.code}</td>
                            <td className={stickyName(even)}><Link href={`/clients/${c.id}`} className="hover:text-blue-600 hover:underline" onClick={e => e.stopPropagation()}>{c.name}</Link></td>
                            <td className={`${td} tabular-nums text-right`}>{fmtAmount(p?.settle_corp_tax_amount)}</td>
                            <td className={`${td} tabular-nums text-right font-semibold text-blue-700`}>{corpInterim}</td>
                            <td className={`${td} tabular-nums text-right border-l border-gray-200`}>{fmtAmount(p?.settle_con_tax_amount)}</td>
                            <td className={`${td} text-center`}>{conCount}</td>
                            <td className={`${td} tabular-nums text-right font-semibold text-blue-700`}>{conInterim}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })()}

          <div className="flex items-center gap-3 mb-3 flex-wrap">
            {year <= 2026 ? (
              <>
                <select
                  value={selectedSheet}
                  onChange={e => setSelectedSheet(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm min-w-28"
                >
                  {sheets.length === 0
                    ? <option value="6月">（読み込み中...）</option>
                    : sheets.map(s => <option key={s.name} value={s.name}>{s.name}</option>)
                  }
                </select>
                <button onClick={importFromSheet} disabled={importing}
                  className="flex items-center gap-1.5 bg-purple-700 hover:bg-purple-800 text-white px-4 py-1.5 rounded-lg text-sm font-medium disabled:opacity-50">
                  <RefreshCw size={13} className={importing ? 'animate-spin' : ''} />
                  {importing ? '読み込み中...' : 'スプレッドシートから読み込む'}
                </button>
              </>
            ) : null}
            <select value={filterTaxMonth} onChange={e => setFilterTaxMonth(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm">
              <option value="">月（全て）</option>
              {[1,2,3,4,5,6,7,8,9,10,11,12].map(m => <option key={m} value={String(m)}>{m}月</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer select-none">
              <input type="checkbox" checked={filterHasAmount} onChange={e => setFilterHasAmount(e.target.checked)}
                className="w-4 h-4 accent-purple-700" />
              納付額あり のみ表示
            </label>
            {scheduleInfo && (
              <span className="text-xs text-gray-500">
                合計 {scheduleInfo.count}件
                　最終読み込み: {new Date(scheduleInfo.imported_at!).toLocaleString('ja-JP', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' })}
              </span>
            )}
          </div>

          <div className={tableContainer} style={containerStyle}>
            <table className="min-w-full border-collapse" style={{ fontSize: '11px' }}>
              <thead>
                <tr className={`${H1} text-white`}>
                  <th className={`sticky left-0 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-20`}>顧客コード</th>
                  <th className={`sticky left-20 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-44`}>顧客名</th>
                  <th className={`${thH1} border-r border-purple-600`}>担当者</th>
                  <th className={thH1}>税目</th>
                  <th className={thH1}>納付額</th>
                  <th className={thH1}>回数</th>
                  <th className={`${thH1} text-red-200`}>期限</th>
                  <th className={thH1}>納付方法</th>
                  <th className={thH1}>送付日・申告日</th>
                  <th className={thH1}>納付日</th>
                  <th className={thH1}>連絡日</th>
                  <th className={thH1}>確認</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td colSpan={12} className="text-center py-8 text-gray-400">読み込み中...</td></tr>
                ) : filtered.flatMap((c, ci) => {
                  const even = ci % 2 === 0
                  const bg = even ? 'bg-white' : 'bg-gray-50'
                  const entries = taxSchedules.filter(s => s.matched_client_code === c.code && (!filterTaxMonth || s.month === parseInt(filterTaxMonth)))
                  if (entries.length === 0) {
                    if (filterHasAmount) return []
                    return [(
                      <tr key={c.id} className={bg}>
                        <td className={stickyCode(even)}>{c.code}</td>
                        <td className={stickyName(even)}><Link href={`/clients/${c.id}`} className="hover:text-blue-600 hover:underline" onClick={e => e.stopPropagation()}>{c.name}</Link></td>
                        <td className={`${td} border-r border-gray-200 text-gray-500`}>{c.primary_staff || ''}</td>
                        <td className={td}></td>
                        <td className="px-2 py-2 text-right text-gray-400 text-[11px] tabular-nums">0円</td>
                        <td className={td}></td>
                        <td className={td}></td>
                        <td className={td}></td>
                        <td className={td}></td>
                        <td className={td}></td>
                        <td className={td}></td>
                        <td className={td}></td>
                      </tr>
                    )]
                  }
                  return entries.map((s, ei) => (
                    <tr key={s.id} className={bg}>
                      <td className={stickyCode(even)}>{ei === 0 ? c.code : ''}</td>
                      <td className={stickyName(even)}>{ei === 0 ? <Link href={`/clients/${c.id}`} className="hover:text-blue-600 hover:underline" onClick={e => e.stopPropagation()}>{c.name}</Link> : ''}</td>
                      <td className={`${td} border-r border-gray-200 text-gray-500`}>{ei === 0 ? (c.primary_staff || '') : ''}</td>
                      <td className={td}>{s.tax_type || ''}</td>
                      <td className="px-2 py-2 text-right text-gray-800 text-[11px] font-medium tabular-nums">{s.amount || ''}</td>
                      <td className={td}>{s.installment || ''}</td>
                      <td className="px-2 py-2 text-center text-red-600 font-medium text-[11px]">{s.deadline || ''}</td>
                      <td className={`${td} hover:bg-yellow-50`}>{edCell(s, 'payment_method')}</td>
                      <td className={`${td} hover:bg-yellow-50`}>{edCell(s, 'send_date')}</td>
                      <td className={`${td} hover:bg-yellow-50`}>{edCell(s, 'payment_date')}</td>
                      <td className={`${td} hover:bg-yellow-50`}>{edCell(s, 'contact_date')}</td>
                      <td className={`${td} hover:bg-yellow-50`}>{edCell(s, 'confirmation', s.confirmation ? 'text-green-600 font-medium' : '')}</td>
                    </tr>
                  ))
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===== 決算業務 Tab ===== */}
      {activeTab === '決算業務' && (
        <div className={tableContainer} style={containerStyle}>
          <table className="min-w-full border-collapse" style={{ fontSize: '11px' }}>
            <thead>
              <tr className={`${H1} text-white`}>
                <th className={`sticky left-0 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-20`}>顧客コード</th>
                <th className={`sticky left-20 top-0 z-40 ${H1} px-3 py-2 text-left whitespace-nowrap w-44 border-r border-purple-600`}>顧客名</th>
                <th className={`${thH1} border-l border-purple-600`}>消費税判定</th>
                <th className={thH1}>資料収集</th>
                <th className={thH1}>申告書作成</th>
                <th className={thH1}>連絡</th>
                <th className={thH1}>電子申告</th>
                <th className={`${thH1} border-l border-purple-600`}>納付方法/<br/>納付日</th>
                <th className={thH1}>ダイレクト納付登録<br/>（国税/地方税）</th>
                <th className={thH1}>登録口座</th>
                <th className={thH1}>返却書類</th>
                <th className={`${thH1} border-l border-purple-600`}>役員変更</th>
                <th className={`${thH1} border-l border-purple-600`}>法人税<br/>確定額</th>
                <th className={thH1}>消費税<br/>確定額</th>
                <th className={thH1}>来期<br/>法人税中間</th>
                <th className={thH1}>来期<br/>消費税中間</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={16} className="text-center py-8 text-gray-400">読み込み中...</td></tr>
              ) : filtered.map((c, ri) => {
                const p = prog(c.code)
                const even = ri % 2 === 0
                const isHL = c.id === highlightClientId
                return (
                  <tr key={c.id}
                    ref={isHL ? highlightRef : null}
                    onClick={() => openSettleModal(c)}
                    className={`cursor-pointer hover:bg-blue-50 ${isHL ? 'bg-orange-100 outline outline-2 outline-orange-400' : even ? 'bg-white' : 'bg-gray-50'}`}>
                    <td className={stickyCode(even)}>{c.code}</td>
                    <td className={stickyName(even)}><Link href={`/clients/${c.id}`} className="hover:text-blue-600 hover:underline" onClick={e => e.stopPropagation()}>{c.name}</Link></td>
                    <td className={`${td} border-l border-gray-100`}>{p?.settle_consumption_judged || ''}</td>
                    <td className={td}>{fmtDate(p?.settle_materials)}</td>
                    <td className={td}>{fmtDate(p?.settle_return_prepared)}</td>
                    <td className={td}>{fmtDate(p?.settle_contact)}</td>
                    <td className={td}>{fmtDate(p?.settle_filed)}</td>
                    <td className={`${td} border-l border-gray-100 text-left whitespace-pre-line`}>
                      {p?.settle_payment_method || ''}{p?.settle_payment_method && p?.settle_payment ? '　' : ''}{fmtDate(p?.settle_payment)}
                    </td>
                    <td className={`${td} text-left whitespace-nowrap`}>
                      {p?.direct_debit_national || '—'} / {p?.direct_debit_local || '—'}
                    </td>
                    <td className={`${td} text-left`}>{p?.direct_debit_account || ''}</td>
                    <td className={`${td} text-center`}>{p?.settle_return_docs === '1' ? '✓' : ''}</td>
                    <td className={`${td} border-l border-gray-100`}>{p?.director_change || ''}</td>
                    <td className={`${td} border-l border-gray-100 tabular-nums text-right`}>{fmtAmount(p?.settle_corp_tax_amount)}</td>
                    <td className={`${td} tabular-nums text-right`}>{fmtAmount(p?.settle_con_tax_amount)}</td>
                    <td className={`${td} tabular-nums text-right text-blue-700 font-medium`}>
                      {fmtAmount(p?.settle_next_corp_interim)}
                    </td>
                    <td className={`${td} tabular-nums text-right text-blue-700 font-medium`}>
                      {fmtAmount(p?.settle_next_con_interim)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ===== 月次進捗 モーダル ===== */}
      {monthModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl p-6 w-80">
            <div className="flex justify-between items-start mb-4">
              <div>
                <div className="font-bold text-gray-800">{monthModal.client.name}</div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-blue-600 font-medium">{year}年</span>
                  <select
                    value={monthModal.month}
                    onChange={e => {
                      const m = Number(e.target.value)
                      setMonthModal({ client: monthModal.client, month: m })
                      setMonthRangeEnd(prev => prev !== null && prev < m ? m : prev)
                    }}
                    className="text-sm text-blue-600 font-medium border-0 bg-transparent focus:outline-none cursor-pointer">
                    {MONTHS.map(m => <option key={m} value={m}>{m}月</option>)}
                  </select>
                  <span className="text-xs text-gray-400">〜</span>
                  <select
                    value={monthRangeEnd ?? monthModal.month}
                    onChange={e => {
                      const v = Number(e.target.value)
                      setMonthRangeEnd(v === monthModal.month ? null : v)
                      setMonthRangeFields(new Set(MONTHLY_FIELDS.map(f => f.key)))
                    }}
                    className="text-sm text-blue-600 font-medium border-0 bg-transparent focus:outline-none cursor-pointer">
                    {MONTHS.filter(m => Number(m) >= monthModal.month).map(m => <option key={m} value={m}>{m}月</option>)}
                  </select>
                  {monthModal.month > 1 && (
                    <button
                      onClick={copyPrevMonth}
                      className="text-xs px-2 py-0.5 bg-gray-50 text-gray-600 border border-gray-300 rounded-full hover:bg-gray-100 transition">
                      ← 前月の複写
                    </button>
                  )}
                  {(monthRangeEnd ?? monthModal.month) < 12 && !monthRangeEnd && (
                    <button
                      onClick={() => saveMonthModal(true)}
                      disabled={saving}
                      className="text-xs px-2 py-0.5 bg-blue-50 text-blue-600 border border-blue-200 rounded-full hover:bg-blue-100 disabled:opacity-50 transition">
                      保存して次月へ →
                    </button>
                  )}
                </div>
              </div>
              <button onClick={() => setMonthModal(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            {monthRangeEnd && monthRangeEnd !== monthModal.month && (
              <div className="mb-3 px-3 py-2 bg-blue-50 rounded-lg text-xs text-blue-700">
                <span className="font-medium">一括適用する項目を選択</span>（チェックした項目を {monthModal.month}〜{monthRangeEnd}月に適用）
              </div>
            )}
            <div className="space-y-3">
              {MONTHLY_FIELDS.map(f => {
                const isRangeActive = !!monthRangeEnd && monthRangeEnd !== monthModal.month
                const checked = monthRangeFields.has(f.key)
                return (
                <div key={f.key} className={`flex items-center gap-3 ${isRangeActive && !checked ? 'opacity-40' : ''}`}>
                  {isRangeActive && (
                    <input type="checkbox" checked={checked}
                      onChange={() => setMonthRangeFields(prev => {
                        const next = new Set(prev)
                        next.has(f.key) ? next.delete(f.key) : next.add(f.key)
                        return next
                      })}
                      className="w-3.5 h-3.5 rounded accent-blue-600 shrink-0 cursor-pointer" />
                  )}
                  <label className="text-xs font-medium text-gray-500 w-16 shrink-0">{f.label}</label>
                  {f.type === 'date' ? (
                    <DatePartInput
                      value={monthDates[f.key] || ''}
                      onChange={v => setMonthDates(d => ({ ...d, [f.key]: v }))}
                    />
                  ) : (
                    <input type="text" inputMode="numeric"
                      value={fmtFee(monthDates[f.key])}
                      onChange={e => {
                        const raw = e.target.value.normalize('NFKC').replace(/[^0-9]/g, '')
                        setMonthDates(d => ({ ...d, [f.key]: raw }))
                      }}
                      placeholder="例: 10,000" className={inp} />
                  )}
                  {monthDates[f.key] && (
                    <button onClick={() => setMonthDates(d => ({ ...d, [f.key]: '' }))} className="text-gray-300 hover:text-gray-500 text-xs">✕</button>
                  )}
                  {f.key === 'monthly_completion' && monthDates.monthly_completion && (
                    <StaffSelect value={monthDates.monthly_completion_staff}
                      onChange={v => setMonthDates(d => ({ ...d, monthly_completion_staff: v }))}
                      emptyLabel={staffLabel(monthModal.client.primary_staff)}
                      className={staffSelectCls(isRetired(monthModal.client.primary_staff) && !monthDates.monthly_completion_staff)} />
                  )}
                </div>
                )
              })}
              {extraFeeFieldsFor(monthModal.client, monthModal.month).map(f => (
                <div key={f.key} className="flex items-center gap-3">
                  <label className="text-xs font-medium text-gray-500 w-16 shrink-0">{f.label}</label>
                  <input type="text" inputMode="numeric"
                    value={fmtFee(monthDates[f.key])}
                    onChange={e => {
                      const raw = e.target.value.normalize('NFKC').replace(/[^0-9]/g, '')
                      setMonthDates(d => ({ ...d, [f.key]: raw }))
                    }}
                    placeholder="例: 50,000" className={inp} />
                  {monthDates[f.key] && (
                    <button onClick={() => setMonthDates(d => ({ ...d, [f.key]: '' }))} className="text-gray-300 hover:text-gray-500 text-xs">✕</button>
                  )}
                </div>
              ))}
              {monthModal.client.include_payroll && (
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-pink-600 w-16 shrink-0">給与計算完了</label>
                  <DatePartInput
                    value={monthDates.monthly_payroll || ''}
                    onChange={v => setMonthDates(d => ({ ...d, monthly_payroll: v }))}
                  />
                  {monthDates.monthly_payroll && (
                    <button onClick={() => setMonthDates(d => ({ ...d, monthly_payroll: '' }))} className="text-gray-300 hover:text-gray-500 text-xs">✕</button>
                  )}
                  {monthDates.monthly_payroll && (
                    <StaffSelect value={monthDates.monthly_payroll_staff}
                      onChange={v => setMonthDates(d => ({ ...d, monthly_payroll_staff: v }))}
                      emptyLabel={staffLabel(monthModal.client.payroll_staff || monthModal.client.primary_staff)}
                      className={staffSelectCls(isRetired(monthModal.client.payroll_staff || monthModal.client.primary_staff) && !monthDates.monthly_payroll_staff)} />
                  )}
                </div>
              )}
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={() => setMonthModal(null)} className="flex-1 px-4 py-2 text-sm border border-gray-300 rounded-lg text-gray-600 hover:bg-gray-50">キャンセル</button>
              <button onClick={() => saveMonthModal(false)} disabled={saving} className="flex-1 px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {saving ? '保存中...' : monthRangeEnd && monthRangeEnd !== monthModal.month ? `${monthModal.month}〜${monthRangeEnd}月 一括保存` : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== 決算業務 モーダル ===== */}
      {settleModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl p-6 w-[460px] max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <div>
                <div className="font-bold text-gray-800">{settleModal.name}</div>
                <div className="text-sm text-gray-500">{year}年度 決算業務</div>
              </div>
              <button onClick={() => setSettleModal(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="space-y-3">
              {SETTLE_FIELDS.map(({ key, label, placeholder, type, options }) => (
                <div key={key} className="flex items-center gap-3">
                  <label className="text-xs font-medium text-gray-500 w-36 shrink-0">{label}</label>
                  {type === 'select' ? (
                    <select
                      value={settleForm[key] || ''}
                      onChange={e => setSettleForm(f => ({ ...f, [key]: e.target.value }))}
                      className={inp}
                    >
                      <option value="">-</option>
                      {(options || []).map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : type === 'checkbox' ? (
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={settleForm[key] === '1'}
                        onChange={e => setSettleForm(f => ({ ...f, [key]: e.target.checked ? '1' : '' }))}
                        className="w-4 h-4 accent-purple-700 cursor-pointer"
                      />
                      <span className="text-sm text-gray-700">{settleForm[key] === '1' ? '完了' : '未完了'}</span>
                    </label>
                  ) : type === 'date' ? (
                    <div className="flex items-center gap-2 flex-1">
                      <DatePartInput
                        value={toIso(settleForm[key])}
                        onChange={v => setSettleForm(f => ({ ...f, [key]: v }))}
                      />
                      {settleForm[key] && (
                        <button onClick={() => setSettleForm(f => ({ ...f, [key]: '' }))} className="text-gray-300 hover:text-gray-500 text-xs shrink-0">✕</button>
                      )}
                      {key === 'settle_return_prepared' && settleForm[key] && (
                        <StaffSelect value={settleForm.settle_return_prepared_staff}
                          onChange={v => setSettleForm(f => ({ ...f, settle_return_prepared_staff: v }))}
                          emptyLabel={staffLabel(settleModal.primary_staff)}
                          className={staffSelectCls(isRetired(settleModal.primary_staff) && !settleForm.settle_return_prepared_staff)} />
                      )}
                    </div>
                  ) : type === 'yearmonth' ? (
                    <DirectorChangeInput
                      value={settleForm[key] || ''}
                      onChange={v => setSettleForm(f => ({ ...f, [key]: v }))}
                    />
                  ) : (
                    <input value={settleForm[key] || ''} onChange={e => setSettleForm(f => ({ ...f, [key]: e.target.value }))} placeholder={placeholder} className={inp} />
                  )}
                </div>
              ))}
            </div>

            {/* 納税額・予定納税セクション */}
            <div className="mt-5 pt-4 border-t border-gray-200">
              <p className="text-xs font-semibold text-gray-600 mb-3">当期確定税額</p>
              <div className="space-y-3">
                {/* 法人税確定額 */}
                <div>
                  <div className="flex items-center gap-3">
                    <label className="text-xs font-medium text-gray-500 w-36 shrink-0">法人税確定額</label>
                    <input
                      type="text" inputMode="numeric"
                      value={settleForm['settle_corp_tax_amount'] ? parseInt(settleForm['settle_corp_tax_amount'].replace(/[^0-9]/g, '') || '0', 10).toLocaleString('ja-JP') : ''}
                      onChange={e => {
                        const raw = e.target.value.normalize('NFKC').replace(/[^0-9]/g, '')
                        setSettleForm(f => ({ ...f, settle_corp_tax_amount: raw }))
                      }}
                      placeholder="例: 1,200,000"
                      className={inp}
                    />
                  </div>
                </div>
                {/* 消費税確定額 + 回数 */}
                <div>
                  <div className="flex items-center gap-3">
                    <label className="text-xs font-medium text-gray-500 w-36 shrink-0">消費税確定額</label>
                    <input
                      type="text" inputMode="numeric"
                      value={settleForm['settle_con_tax_amount'] ? parseInt(settleForm['settle_con_tax_amount'].replace(/[^0-9]/g, '') || '0', 10).toLocaleString('ja-JP') : ''}
                      onChange={e => {
                        const raw = e.target.value.normalize('NFKC').replace(/[^0-9]/g, '')
                        setSettleForm(f => ({ ...f, settle_con_tax_amount: raw }))
                      }}
                      placeholder="例: 800,000"
                      className={inp}
                    />
                  </div>
                  <div className="flex items-center gap-3 mt-2">
                    <label className="text-xs font-medium text-gray-500 w-36 shrink-0">中間申告回数</label>
                    <select
                      value={settleForm['settle_con_tax_installments'] || ''}
                      onChange={e => setSettleForm(f => ({ ...f, settle_con_tax_installments: e.target.value }))}
                      className={inp}
                    >
                      <option value="">選択してください</option>
                      {CON_INSTALLMENT_OPTIONS.map(o => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <p className="text-xs font-semibold text-gray-600 mt-4 mb-2">来期予定納税額</p>
              <div className="space-y-3">
                {([
                  { key: 'settle_next_corp_interim', label: '来期法人税中間' },
                  { key: 'settle_next_con_interim',  label: '来期消費税中間（1回分）' },
                ] as const).map(({ key, label }) => (
                  <div key={key}>
                  <div className="flex items-center gap-3">
                    <label className="text-xs font-medium text-gray-500 w-36 shrink-0">{label}</label>
                    <input
                      type="text" inputMode="numeric"
                      value={settleForm[key] ? parseInt(settleForm[key].replace(/[^0-9]/g, '') || '0', 10).toLocaleString('ja-JP') : ''}
                      onChange={e => {
                        const raw = e.target.value.normalize('NFKC').replace(/[^0-9]/g, '')
                        setSettleForm(f => ({ ...f, [key]: raw }))
                      }}
                      placeholder="例: 600,000"
                      className={inp}
                    />
                    {settleForm[key] && (
                      <button onClick={() => setSettleForm(f => ({ ...f, [key]: '' }))} className="text-gray-300 hover:text-gray-500 text-xs">✕</button>
                    )}
                  </div>
                  {key === 'settle_next_con_interim' && (() => {
                    // 1回分の目安：年3回は前期確定額の3/12、年11回は1/12（年1回・0回は出さない）
                    const div = settleForm['settle_con_tax_installments'] === '3' ? 4 : settleForm['settle_con_tax_installments'] === '11' ? 12 : 0
                    const base = parseInt((settleForm['settle_con_tax_amount'] || '').replace(/[^0-9]/g, ''), 10)
                    return (
                      <div className="ml-[9.75rem] mt-1 text-[11px] leading-snug">
                        <div className="text-orange-600">※1回の納付額を入力してください（{div === 4 ? '3回分' : div === 12 ? '11回分' : '複数回分'}の合計ではありません）</div>
                        {div > 0 && base > 0 && (
                          <div className="text-gray-500">目安：前期の確定額 {base.toLocaleString('ja-JP')}円 ÷ {div} ≒ {Math.round(base / div).toLocaleString('ja-JP')}円</div>
                        )}
                      </div>
                    )
                  })()}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex gap-2 mt-6">
              <button onClick={() => setSettleModal(null)} className="flex-1 px-4 py-2 text-sm border border-gray-300 rounded-lg text-gray-600 hover:bg-gray-50">キャンセル</button>
              <button onClick={saveSettleModal} disabled={saving} className="flex-1 px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {saving ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function MonthlyPage() {
  return (
    <Suspense fallback={<div className="text-center py-12 text-gray-400">読み込み中...</div>}>
      <MonthlyContent />
    </Suspense>
  )
}
