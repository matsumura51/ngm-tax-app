'use client'

// 質問事項の定型文を選んで、日付・金額などを入れると文ができる
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { X, FileText } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { QTemplate, fieldsOf, fill, getHistory, addHistory } from '@/lib/questionTemplate'

let cache: QTemplate[] | null = null
let adminCache: boolean | null = null

export async function loadTemplates(force = false): Promise<QTemplate[]> {
  if (cache && !force) return cache
  const { data, error } = await createClient().from('question_templates').select('id, category, title, body, sort_order').order('sort_order')
  if (error) throw new Error(error.message)
  cache = data || []
  return cache
}

async function isAdmin(): Promise<boolean> {
  if (adminCache !== null) return adminCache
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { data } = await supabase.from('users').select('role').eq('id', user.id).single()
  adminCache = data?.role === 'admin'
  return adminCache
}

const fc = 'w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400'

type Props = {
  clientKey: string                 // 通帳・カードの履歴を分ける顧問先コード
  hasText: boolean                  // 今の質問に文が入っているか
  onReplace: (text: string) => void // 今の質問に入れる（置き換え）
  onAddNew: (text: string) => void  // 新しい質問として追加
}

export default function QuestionTemplatePicker(p: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="定型文から質問を作る"
        className="mt-1 flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded border border-indigo-200 text-indigo-600 bg-white hover:bg-indigo-50 flex-shrink-0">
        <FileText size={11} /> 定型文
      </button>
      {open && <PickerModal {...p} onClose={() => setOpen(false)} />}
    </>
  )
}

function PickerModal({ clientKey, hasText, onReplace, onAddNew, onClose }: Props & { onClose: () => void }) {
  const [list, setList] = useState<QTemplate[] | null>(null)
  const [err, setErr] = useState('')
  const [admin, setAdmin] = useState(false)
  const [sel, setSel] = useState<QTemplate | null>(null)
  const [vals, setVals] = useState<Record<string, string>>({})

  useEffect(() => {
    loadTemplates().then(setList).catch(e => setErr(String(e.message || e)))
    isAdmin().then(setAdmin)
  }, [])

  const groups = useMemo(() => {
    const g: { cat: string; list: QTemplate[] }[] = []
    for (const t of list || []) {
      const last = g.find(x => x.cat === t.category)
      if (last) last.list.push(t); else g.push({ cat: t.category, list: [t] })
    }
    return g
  }, [list])

  const fields = sel ? fieldsOf(sel.body) : []
  const text = sel ? fill(sel.body, vals) : ''

  function choose(t: QTemplate) { setSel(t); setVals({}) }
  function done(kind: 'replace' | 'add') {
    if (!sel) return
    for (const f of fields) if (f.history) addHistory(clientKey, f.name, vals[f.name] || '')
    if (kind === 'replace') onReplace(text); else onAddNew(text)
    onClose()
  }
  const setV = (k: string, v: string) => setVals(s => ({ ...s, [k]: v }))

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <h2 className="font-bold text-gray-800">定型文から質問を作る</h2>
          <div className="flex items-center gap-3">
            {admin && <Link href="/question-templates" target="_blank" className="text-xs text-indigo-600 hover:underline">定型文の管理（管理者）</Link>}
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
          </div>
        </div>
        <div className="flex flex-1 min-h-0">
          <div className="w-1/2 border-r overflow-y-auto p-3 space-y-3">
            {err && <div className="text-sm text-red-600">定型文を読めませんでした：{err}</div>}
            {!list && !err && <div className="text-sm text-gray-400">読み込み中...</div>}
            {list && !list.length && <div className="text-sm text-gray-400">定型文がありません</div>}
            {groups.map(g => (
              <div key={g.cat}>
                <div className="text-xs font-bold text-gray-500 mb-1">{g.cat}</div>
                <div className="space-y-1">
                  {g.list.map(t => (
                    <button key={t.id} type="button" onClick={() => choose(t)}
                      className={`w-full text-left text-sm px-2.5 py-1.5 rounded-lg border ${sel?.id === t.id ? 'border-indigo-400 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                      {t.title || t.body}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="w-1/2 overflow-y-auto p-4">
            {!sel ? <div className="text-sm text-gray-400">左から定型文を選んでください</div> : (
              <div className="space-y-3">
                <div>
                  <div className="font-bold text-gray-800">{sel.title || '定型文'}</div>
                  <div className="text-sm text-gray-600 mt-1 leading-relaxed">
                    {sel.body.split(/(\{[^{}]+\})/).map((part, k) => /^\{[^{}]+\}$/.test(part)
                      ? <span key={k} className="px-0.5 rounded bg-amber-100 text-amber-800">{part}</span>
                      : <span key={k}>{part}</span>)}
                  </div>
                </div>
                {fields.length === 0 && <div className="text-xs text-gray-500">入力する欄はありません</div>}
                {fields.map(f => (
                  <div key={f.name}>
                    <label className="block text-xs font-medium text-gray-500 mb-1">{f.name}</label>
                    {f.kind === 'period' ? (
                      <div className="flex items-center gap-2">
                        <input className={fc} placeholder="例：5/1" value={(vals[f.name] || '').split('|')[0] || ''}
                          onChange={e => setV(f.name, `${e.target.value}|${(vals[f.name] || '').split('|')[1] || ''}`)} />
                        <span className="text-gray-400">～</span>
                        <input className={fc} placeholder="例：5/31" value={(vals[f.name] || '').split('|')[1] || ''}
                          onChange={e => setV(f.name, `${(vals[f.name] || '').split('|')[0] || ''}|${e.target.value}`)} />
                      </div>
                    ) : (
                      <>
                        <input className={fc} placeholder={f.hint} value={vals[f.name] || ''} list={f.history ? `qtpl-${f.name}` : undefined}
                          inputMode={f.kind === 'amount' || f.kind === 'month' ? 'numeric' : undefined}
                          onChange={e => setV(f.name, e.target.value)} />
                        {f.history && (
                          <datalist id={`qtpl-${f.name}`}>
                            {getHistory(clientKey, f.name).map(h => <option key={h} value={h} />)}
                          </datalist>
                        )}
                      </>
                    )}
                  </div>
                ))}
                <div>
                  <div className="text-xs font-medium text-gray-500 mb-1">できあがる文</div>
                  <div className="text-sm bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 whitespace-pre-wrap">{text}</div>
                  <div className="text-[11px] text-gray-400 mt-1">入れた後でも、文は自由に直せます</div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  {hasText ? (
                    <>
                      <button type="button" onClick={() => done('add')} className="px-3 py-1.5 text-sm border border-indigo-300 text-indigo-700 rounded-lg hover:bg-indigo-50">新しい質問として追加</button>
                      <button type="button" onClick={() => done('replace')} className="px-3 py-1.5 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">この質問と置き換える</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => done('replace')} className="px-4 py-1.5 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">この質問に入れる</button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
