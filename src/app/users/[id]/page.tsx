'use client'

import { useEffect, useState, useRef, use } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { User } from '@/lib/types'
import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { confirmLeaveIfDirty, setUnsavedChanges, useUnsavedGuard } from '@/lib/unsavedGuard'

const inputClass = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const DIVISION_OPTIONS = ['管理部', '事業部1', '事業部2', '事業部3']

export default function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [form, setForm] = useState({ name: '', code: '', department: '', role: 'staff', hire_date: '', leave_date: '', division: '', monthly_target_squares: '' })
  const [hasTargetColumn, setHasTargetColumn] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const initialSnapshot = useRef<string | null>(null)

  useEffect(() => { checkAdminAndLoad() }, [id])

  useUnsavedGuard(initialSnapshot.current !== null && JSON.stringify(form) !== initialSnapshot.current)

  async function checkAdminAndLoad() {
    const supabase = createClient()
    const { data: { user: authUser } } = await supabase.auth.getUser()
    if (!authUser) { router.push('/login'); return }

    const { data: profile } = await supabase.from('users').select('role').eq('id', authUser.id).single()
    if (profile?.role !== 'admin') {
      router.push('/dashboard')
      return
    }
    setIsAdmin(true)
    await load()
  }

  async function load() {
    const supabase = createClient()
    const { data } = await supabase.from('users').select('*').eq('id', id).single()
    if (data) {
      setUser(data)
      const loadedForm = { name: data.name || '', code: data.code || '', department: data.department || '', role: data.role || 'staff', hire_date: data.hire_date || '', leave_date: data.leave_date || '', division: data.division || '', monthly_target_squares: data.monthly_target_squares != null ? String(data.monthly_target_squares) : '' }
      // DBに列が追加されるまでは目標マス数を保存しない（列が無いと保存エラーになるため）
      setHasTargetColumn('monthly_target_squares' in data)
      setForm(loadedForm)
      initialSnapshot.current = JSON.stringify(loadedForm)
    }
  }

  async function save() {
    setSaving(true)
    const supabase = createClient()
    const { error } = await supabase.from('users').update({
      name: form.name.trim(),
      code: form.code || null,
      department: form.department || null,
      role: form.role,
      hire_date: form.hire_date || null,
      leave_date: form.leave_date || null,
      division: form.division || null,
      ...(hasTargetColumn ? { monthly_target_squares: form.monthly_target_squares ? parseInt(form.monthly_target_squares, 10) : null } : {}),
    }).eq('id', id)
    if (error) { alert('エラー: ' + error.message); setSaving(false); return }
    // 退職日が入っていればログイン不可、消せばログイン可に戻す
    const res = await fetch('/api/users/set-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, leave_date: form.leave_date || null }),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      alert(`保存しましたが、ログイン可否の切り替えに失敗しました: ${err.error || res.status}`)
    }
    setSaved(true); setTimeout(() => setSaved(false), 2000)
    initialSnapshot.current = JSON.stringify(form)
    setUnsavedChanges(false)
    setSaving(false)
  }

  if (!isAdmin || !user) return <div className="p-6 text-gray-400">読み込み中...</div>

  return (
    <div className="p-6 max-w-xl">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/users" onNavigate={e => { if (!confirmLeaveIfDirty()) e.preventDefault() }} className="text-gray-400 hover:text-gray-600">
          <ChevronLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-800">ユーザー編集</h1>
      </div>

      <div className="bg-white rounded-xl shadow p-6">
        <div className="mb-4 p-3 bg-gray-50 rounded-lg">
          <div className="text-xs text-gray-500 mb-1">メールアドレス（変更不可）</div>
          <div className="text-sm text-gray-700">{user.email}</div>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">氏名 *</label>
            <input className={inputClass} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">コード</label>
            <input className={inputClass} value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} placeholder="例：001" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">所属</label>
            <select className={inputClass} value={form.division} onChange={e => setForm(f => ({ ...f, division: e.target.value }))}>
              <option value="">選択してください</option>
              {DIVISION_OPTIONS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">毎月の目標マス数（進捗グラフ）</label>
            <input type="text" inputMode="numeric" className={inputClass} value={form.monthly_target_squares}
              onChange={e => setForm(f => ({ ...f, monthly_target_squares: e.target.value.replace(/[^0-9]/g, '') }))}
              placeholder="例：30" disabled={!hasTargetColumn} />
            <p className="text-xs text-gray-400 mt-1">
              {hasTargetColumn ? '所属事業部の全員の合計が、進捗グラフの月末の目標になります' : 'データベースの準備（列の追加）が済むと入力できます'}
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">入社日</label>
            <input type="date" className={inputClass} value={form.hire_date} onChange={e => setForm(f => ({ ...f, hire_date: e.target.value }))} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">退社日</label>
            <input type="date" className={inputClass} value={form.leave_date} onChange={e => setForm(f => ({ ...f, leave_date: e.target.value }))} />
            <p className="text-xs text-gray-400 mt-0.5">退社日を入れて保存すると、すぐにログインできなくなります（消すとログインできる状態に戻ります）</p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">部署</label>
            <input className={inputClass} value={form.department} onChange={e => setForm(f => ({ ...f, department: e.target.value }))} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">権限</label>
            <select className={inputClass} value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
              <option value="staff">スタッフ</option>
              <option value="admin">管理者</option>
            </select>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <Link href="/users" onNavigate={e => { if (!confirmLeaveIfDirty()) e.preventDefault() }} className="px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50">
            戻る
          </Link>
          <button onClick={save} disabled={saving} className="px-6 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50">
            {saved ? '保存しました' : saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
