'use client'

// 質問事項の定型文の管理。見るのは誰でも、追加・変更・削除・並べ替えは管理者だけ
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronUp, ChevronDown, Trash2, Pencil, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { QTemplate, fieldsOf } from '@/lib/questionTemplate'
import { loadTemplates } from '@/components/QuestionTemplatePicker'

const ic = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const CATS = ['入金', '支払', 'カード・現金', '資料', 'その他']

export default function QuestionTemplatesPage() {
  const [list, setList] = useState<QTemplate[]>([])
  const [admin, setAdmin] = useState(false)
  const [edit, setEdit] = useState<{ id?: string; category: string; title: string; body: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function reload() { setList(await loadTemplates(true)) }
  useEffect(() => {
    loadTemplates(true).then(setList).catch(e => alert('読み込めませんでした: ' + e.message));
    (async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data } = await supabase.from('users').select('role').eq('id', user.id).single()
      setAdmin(data?.role === 'admin')
    })()
  }, [])

  async function call(body: object) {
    setBusy(true)
    const r = await fetch('/api/question-templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) { alert('エラー: ' + (j.error || r.status)); return false }
    await reload()
    return true
  }

  async function saveEdit() {
    if (!edit) return
    if (await call({ op: 'save', ...edit })) setEdit(null)
  }
  async function move(i: number, d: -1 | 1) {
    const j = i + d
    if (j < 0 || j >= list.length) return
    const ids = list.map(t => t.id)
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    await call({ op: 'order', ids })
  }

  return (
    <div className="p-6 max-w-3xl">
      <div className="flex items-center gap-3 mb-2">
        <Link href="/client-questions" className="text-gray-400 hover:text-gray-600"><ChevronLeft size={20} /></Link>
        <h1 className="text-2xl font-bold text-gray-800">質問事項の定型文</h1>
        {admin && (
          <button onClick={() => setEdit({ category: CATS[0], title: '', body: '' })} className="ml-auto flex items-center gap-1 px-3 py-1.5 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
            <Plus size={14} /> 定型文を追加
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500 mb-4">
        文の中の {'{日付}'} {'{金額}'} {'{相手先}'} {'{月}'} {'{期間}'} {'{通帳}'} {'{カード}'} は、選んだときに入力する欄になります（それ以外の {'{〇〇}'} も文字の欄になります）。
        {!admin && ' 追加・変更・削除は管理者だけができます。'}
      </p>

      {edit && (
        <div className="bg-white rounded-xl shadow p-4 mb-4 space-y-3">
          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">分類</label>
              <input className={ic} list="qtpl-cats" value={edit.category} onChange={e => setEdit({ ...edit, category: e.target.value })} />
              <datalist id="qtpl-cats">{CATS.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <div className="col-span-3">
              <label className="block text-xs text-gray-500 mb-1">名前（選ぶときに出る短い名前）</label>
              <input className={ic + ' mb-2'} value={edit.title} placeholder="例：入金内容の確認" onChange={e => setEdit({ ...edit, title: e.target.value })} />
              <label className="block text-xs text-gray-500 mb-1">文</label>
              <textarea className={ic} rows={2} value={edit.body} onChange={e => setEdit({ ...edit, body: e.target.value })} />
              <div className="text-[11px] text-gray-400 mt-1">入力する欄：{fieldsOf(edit.body).map(f => f.name).join('、') || 'なし'}</div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setEdit(null)} className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg">やめる</button>
            <button onClick={saveEdit} disabled={busy} className="px-4 py-1.5 text-sm bg-indigo-600 text-white rounded-lg disabled:opacity-50">保存</button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl shadow divide-y">
        {list.map((t, i) => (
          <div key={t.id} className="flex items-center gap-3 px-4 py-2 text-sm">
            <span className="w-24 text-xs text-gray-500 flex-shrink-0">{t.category}</span>
            <span className="flex-1"><span className="font-medium text-gray-800">{t.title || '（名前なし）'}</span><span className="block text-xs text-gray-500">{t.body}</span></span>
            {admin && (
              <div className="flex items-center gap-1 flex-shrink-0">
                <button disabled={busy || i === 0} onClick={() => move(i, -1)} className="text-gray-400 hover:text-gray-700 disabled:opacity-30" title="上へ"><ChevronUp size={16} /></button>
                <button disabled={busy || i === list.length - 1} onClick={() => move(i, 1)} className="text-gray-400 hover:text-gray-700 disabled:opacity-30" title="下へ"><ChevronDown size={16} /></button>
                <button onClick={() => setEdit({ id: t.id, category: t.category, title: t.title || '', body: t.body })} className="text-gray-400 hover:text-indigo-600" title="変更"><Pencil size={14} /></button>
                <button disabled={busy} onClick={() => { if (confirm('この定型文を削除しますか？')) call({ op: 'delete', id: t.id }) }} className="text-gray-300 hover:text-red-500" title="削除"><Trash2 size={14} /></button>
              </div>
            )}
          </div>
        ))}
        {!list.length && <div className="px-4 py-6 text-sm text-gray-400 text-center">定型文がありません</div>}
      </div>
    </div>
  )
}
