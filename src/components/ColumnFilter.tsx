'use client'

// 一覧の表で、列ごとの絞り込み（見出しの下の欄）と並べ替え（見出しを押す）をする
// 絞り込み・並べ替えは、このパソコンに覚える（localStorage）
import { useState } from 'react'
import { X } from 'lucide-react'

export type ColKind = 'text' | 'select' | 'date' | 'bool' | 'amount'
type Val = string | number | boolean | null | undefined
export type ColDef<T> = {
  key: string
  kind: ColKind
  get: (r: T) => Val
  order?: string[]          // select：並べ替えの順（進捗など）
  yes?: string; no?: string // bool・date：選択肢の名前
}
export type SortState = { key: string; dir: 'asc' | 'desc' } | null
type Saved = { sort: SortState; filters: Record<string, string> }

const EMPTY = '__empty__'
const norm = (s: string) => s.normalize('NFKC').toLowerCase()
const isEmpty = (v: Val) => v === null || v === undefined || v === '' || v === 0

function load(key: string): Saved {
  if (typeof window === 'undefined') return { sort: null, filters: {} }
  try {
    const s = JSON.parse(localStorage.getItem('colfilter:' + key) || 'null')
    if (s && typeof s === 'object') return { sort: s.sort || null, filters: s.filters || {} }
  } catch { /* ignore */ }
  return { sort: null, filters: {} }
}

export function useColumnTable<T>(storageKey: string, cols: ColDef<T>[]) {
  const [state, setState] = useState<Saved>(() => load(storageKey))
  const save = (s: Saved) => {
    setState(s)
    try { localStorage.setItem('colfilter:' + storageKey, JSON.stringify(s)) } catch { /* ignore */ }
  }
  const col = (key: string) => cols.find(c => c.key === key)

  function match(c: ColDef<T>, r: T, f: string): boolean {
    const v = c.get(r)
    if (c.kind === 'text') return norm(String(v ?? '')).includes(norm(f))
    if (c.kind === 'select') return f === EMPTY ? isEmpty(v) : String(v ?? '') === f
    if (c.kind === 'bool') return f === 'yes' ? !!v : !v
    return f === 'yes' ? !isEmpty(v) : isEmpty(v) // date・amount：済/未、あり/なし
  }

  function cmp(c: ColDef<T>, a: T, b: T): number {
    const va = c.get(a), vb = c.get(b)
    if (c.kind === 'bool') return (va ? 1 : 0) - (vb ? 1 : 0)
    if (c.kind === 'select' && c.order) {
      const ia = c.order.indexOf(String(va ?? '')), ib = c.order.indexOf(String(vb ?? ''))
      return ia - ib
    }
    if (typeof va === 'number' && typeof vb === 'number') return va - vb
    return String(va).localeCompare(String(vb), 'ja', { numeric: true })
  }

  // 絞り込んで並べ替える（空欄はいつも下）
  function apply(rows: T[]): T[] {
    const fs = Object.entries(state.filters).filter(([k, f]) => f.trim() !== '' && col(k))
    let out = fs.length ? rows.filter(r => fs.every(([k, f]) => match(col(k)!, r, f))) : rows
    const s = state.sort, c = s && col(s.key)
    if (s && c) {
      const sign = s.dir === 'asc' ? 1 : -1
      out = [...out].sort((a, b) => {
        if (c.kind !== 'bool') {
          const ea = isEmpty(c.get(a)), eb = isEmpty(c.get(b))
          if (ea !== eb) return ea ? 1 : -1
          if (ea && eb) return 0
        }
        return sign * cmp(c, a, b)
      })
    }
    return out
  }

  function toggleSort(key: string) {
    const s = state.sort
    const next: SortState = !s || s.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null
    save({ ...state, sort: next })
  }
  const setFilter = (key: string, v: string) => save({ ...state, filters: { ...state.filters, [key]: v } })
  const active = Object.values(state.filters).some(f => f.trim() !== '') || !!state.sort
  const clear = () => save({ sort: null, filters: {} })

  // 見出し：押すと並べ替え（部品ではなく関数で返す＝入力中に作り直されないように）
  function sortLabel(k: string, children: React.ReactNode) {
    const s = state.sort?.key === k ? state.sort.dir : null
    return (
      <button type="button" onClick={() => toggleSort(k)} title="押すと並べ替え（小さい順 → 大きい順 → 元の順）"
        className={`inline-flex items-center gap-0.5 hover:text-blue-600 ${s ? 'text-blue-700 font-bold' : ''}`}>
        {children}<span className="text-[9px] w-2">{s === 'asc' ? '▲' : s === 'desc' ? '▼' : ''}</span>
      </button>
    )
  }

  // 見出しの下の絞り込み欄
  function filter(k: string, rows: T[]) {
    const c = col(k)
    if (!c) return null
    const v = state.filters[k] || ''
    const cls = `w-full min-w-0 border rounded px-1 py-0.5 text-[11px] font-normal ${v ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-gray-200 bg-white text-gray-600'}`
    if (c.kind === 'text') return <input className={cls} value={v} placeholder="検索" onChange={e => setFilter(k, e.target.value)} />
    let opts: [string, string][]
    if (c.kind === 'select') {
      const vals = Array.from(new Set(rows.map(r => c.get(r)).filter(x => !isEmpty(x)).map(x => String(x))))
      vals.sort((a, b) => c.order ? c.order.indexOf(a) - c.order.indexOf(b) : a.localeCompare(b, 'ja', { numeric: true }))
      opts = [...vals.map(x => [x, x] as [string, string]), [EMPTY, '（空欄）']]
    } else if (c.kind === 'bool') opts = [['yes', c.yes || '✓'], ['no', c.no || '未']]
    else if (c.kind === 'date') opts = [['yes', c.yes || '済'], ['no', c.no || '未']]
    else opts = [['yes', 'あり'], ['no', 'なし']]
    return (
      <select className={cls} value={v} onChange={e => setFilter(k, e.target.value)}>
        <option value="">全て</option>
        {opts.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
      </select>
    )
  }

  function clearButton() {
    if (!active) return null
    return (
      <button type="button" onClick={clear}
        className="flex items-center gap-1 text-xs px-2 py-1 border border-blue-300 text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100">
        <X size={12} /> 列の絞り込み・並べ替えを解除
      </button>
    )
  }

  return { apply, sortLabel, filter, clearButton, active }
}
