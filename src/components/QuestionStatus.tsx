'use client'

// 質問ごとのステータス（対応中・先方待ち）と、質問の一覧の絞り込み・並べ替え・回答済みの表示
import { useEffect, useMemo, useState } from 'react'
import type { QItem, QStatus } from '@/lib/questionFiles'

export const Q_STATUS_LABEL: Record<QStatus, string> = { doing: '対応中', waiting: '先方待ち' }
const ON: Record<QStatus, string> = {
  doing: 'bg-blue-500 border-blue-500 text-white',
  waiting: 'bg-orange-500 border-orange-500 text-white',
}
const OFF: Record<QStatus, string> = {
  doing: 'bg-white border-gray-300 text-gray-500 hover:border-blue-400 hover:text-blue-600',
  waiting: 'bg-white border-gray-300 text-gray-500 hover:border-orange-400 hover:text-orange-600',
}

// 質問ごとのボタン：押すと付く・もう一度押すと外れる（2つは同時に付かない）
export function ItemStatusButtons({ status, onChange }: { status?: QStatus; onChange: (s: QStatus | undefined) => void }) {
  return (
    <div className="flex flex-col gap-1 flex-shrink-0">
      {(['doing', 'waiting'] as QStatus[]).map(s => (
        <button key={s} type="button" onClick={() => onChange(status === s ? undefined : s)}
          title={status === s ? `「${Q_STATUS_LABEL[s]}」を外す` : `「${Q_STATUS_LABEL[s]}」にする`}
          className={`text-[11px] leading-none px-1.5 py-1 rounded border whitespace-nowrap transition ${status === s ? ON[s] : OFF[s]}`}>
          {Q_STATUS_LABEL[s]}
        </button>
      ))}
    </div>
  )
}

type Filter = 'all' | QStatus | 'none'
type Sort = 'input' | 'status'
const FILTER_LABEL: Record<Filter, string> = { all: 'すべて', doing: '対応中', waiting: '先方待ち', none: 'ステータスなし' }
const SHOW_KEY = 'cq-show-answered'
const rank = (it: QItem) => (it.answered ? 3 : it.status === 'doing' ? 0 : it.status === 'waiting' ? 1 : 2)

// 表示する質問の番号（元の並びの番号）。絞り込み・並べ替えは表示だけで、保存する順番は変えない
export function useQuestionView(items: QItem[]) {
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('input')
  const [showAnswered, setShowAnsweredRaw] = useState(true)
  // 保存した設定は表示のあとで読む（サーバーでの表示と食い違わないように）
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { if (localStorage.getItem(SHOW_KEY) === '0') setShowAnsweredRaw(false) } catch { /* 使えないとき */ } }, [])
  const setShowAnswered = (v: boolean) => { setShowAnsweredRaw(v); try { localStorage.setItem(SHOW_KEY, v ? '1' : '0') } catch { /* 使えないとき */ } }
  const order = useMemo(() => {
    const idx = items.map((_, i) => i).filter(i => {
      const it = items[i]
      if (!showAnswered && it.answered) return false
      if (filter === 'all') return true
      if (filter === 'none') return !it.status && !it.answered
      return it.status === filter
    })
    return sort === 'status' ? idx.sort((a, b) => rank(items[a]) - rank(items[b]) || a - b) : idx
  }, [items, filter, sort, showAnswered])
  const counts = useMemo(() => ({
    doing: items.filter(it => it.status === 'doing').length,
    waiting: items.filter(it => it.status === 'waiting').length,
    answered: items.filter(it => it.answered).length,
  }), [items])
  // 絞り込み中・並べ替え中は、ドラッグでの並べ替えを止める
  const dragOff = filter !== 'all' || sort !== 'input' || (!showAnswered && counts.answered > 0)
  return { filter, setFilter, sort, setSort, showAnswered, setShowAnswered, order, counts, dragOff, hidden: items.length - order.length }
}
type View = ReturnType<typeof useQuestionView>

// 回答済みの表示の有無（「前月の未回答を取り込む」の左）
export function ShowAnsweredToggle({ view }: { view: View }) {
  return (
    <label className="flex items-center gap-1 text-xs text-gray-600 cursor-pointer select-none">
      <input type="checkbox" checked={view.showAnswered} onChange={e => view.setShowAnswered(e.target.checked)} />
      回答済みを表示{view.counts.answered > 0 && `（${view.counts.answered}件）`}
    </label>
  )
}

// 絞り込み・並べ替え（質問の一覧の上）
export function QuestionViewBar({ view }: { view: View }) {
  const btn = (on: boolean) => `text-xs px-2 py-1 rounded-lg border transition ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'}`
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 text-xs text-gray-500">
      <div className="flex items-center gap-1">
        <span className="mr-1">絞り込み</span>
        {(['all', 'doing', 'waiting', 'none'] as Filter[]).map(f => (
          <button key={f} type="button" className={btn(view.filter === f)} onClick={() => view.setFilter(f)}>
            {FILTER_LABEL[f]}{f === 'doing' || f === 'waiting' ? `（${view.counts[f]}）` : ''}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <span className="mr-1">並べ替え</span>
        <button type="button" className={btn(view.sort === 'input')} onClick={() => view.setSort('input')}>入力した順</button>
        <button type="button" className={btn(view.sort === 'status')} onClick={() => view.setSort('status')}>ステータス順</button>
      </div>
      {view.dragOff && <span className="text-gray-400">絞り込み・並べ替え中は、ドラッグでの並べ替えはできません{view.hidden > 0 ? `（${view.hidden}件を隠しています）` : ''}</span>}
    </div>
  )
}
