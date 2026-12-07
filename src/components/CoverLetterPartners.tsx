'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import { Plus, Trash2, Upload, Save, X } from 'lucide-react'
import * as XLSX from 'xlsx'
import { createClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/fetchAllRows'
import { CoverPartner } from '@/lib/coverLetter'

const ic = 'w-full border border-gray-300 rounded px-2 py-1 text-sm'
type Form = Omit<CoverPartner, 'id'>
const empty: Form = { name: '', honorific: '御中', postal_code: '', address1: '', address2: '', tel: '', fax: '', notes: '' }

const norm = (s: string | null | undefined) => (s || '').normalize('NFKC').replace(/[\s　]/g, '').toLowerCase()

// 取引先台帳（顧問先以外の送付先）
export default function CoverLetterPartners({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<CoverPartner[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [editId, setEditId] = useState<string | 'new' | null>(null)
  const [form, setForm] = useState<Form>(empty)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const supabase = createClient()
    setRows(await fetchAllRows<CoverPartner>(() => supabase.from('cover_letter_partners').select('*').order('name').order('id')))
    setLoading(false)
  }

  function startEdit(p: CoverPartner | null) {
    setEditId(p ? p.id : 'new')
    setForm(p ? { name: p.name, honorific: p.honorific ?? '', postal_code: p.postal_code, address1: p.address1, address2: p.address2, tel: p.tel, fax: p.fax, notes: p.notes } : empty)
  }

  async function save() {
    if (!form.name.trim()) { alert('名前を入力してください'); return }
    const supabase = createClient()
    const payload = {
      name: form.name.trim(), honorific: form.honorific || null,
      postal_code: form.postal_code?.trim() || null, address1: form.address1?.trim() || null, address2: form.address2?.trim() || null,
      tel: form.tel?.trim() || null, fax: form.fax?.trim() || null, notes: form.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    }
    const { error } = editId === 'new'
      ? await supabase.from('cover_letter_partners').insert(payload)
      : await supabase.from('cover_letter_partners').update(payload).eq('id', editId!)
    if (error) { alert('保存エラー: ' + error.message); return }
    setEditId(null)
    await load()
    onChanged?.()
  }

  async function remove(p: CoverPartner) {
    if (!confirm(`「${p.name}」を取引先台帳から削除しますか？（送付ログは残ります）`)) return
    const supabase = createClient()
    const { error } = await supabase.from('cover_letter_partners').delete().eq('id', p.id)
    if (error) { alert('削除エラー: ' + error.message); return }
    setRows(rs => rs.filter(x => x.id !== p.id))
    onChanged?.()
  }

  // Excel（取引先台帳：郵便番号・宛先１・宛先２・氏名 の見出し）から取り込む。同じ名前・郵便番号のものは飛ばす
  async function importExcel(file: File) {
    const wb = XLSX.read(await file.arrayBuffer())
    let found: { name: string; postal: string; a1: string; a2: string; tel: string; fax: string }[] | null = null
    for (const sn of wb.SheetNames) {
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, blankrows: false, defval: '' })
      const hi = aoa.findIndex(r => r.some(c => /氏名|名称|宛名|取引先名/.test(String(c))) && r.some(c => /郵便/.test(String(c))))
      if (hi < 0) continue
      const head = aoa[hi].map(c => String(c).normalize('NFKC').trim())
      const col = (re: RegExp) => head.findIndex(h => re.test(h))
      const cName = col(/氏名|名称|宛名|取引先名/), cZip = col(/郵便/)
      const cA1 = col(/^(宛先|住所)1$/) >= 0 ? col(/^(宛先|住所)1$/) : col(/住所|宛先/)
      const cA2 = col(/^(宛先|住所)2$/)
      const cTel = col(/電話|TEL/i), cFax = col(/FAX/i)
      found = aoa.slice(hi + 1).map(r => ({
        name: String(r[cName] ?? '').trim(), postal: cZip >= 0 ? String(r[cZip] ?? '').trim() : '',
        a1: cA1 >= 0 ? String(r[cA1] ?? '').trim() : '', a2: cA2 >= 0 ? String(r[cA2] ?? '').trim() : '',
        tel: cTel >= 0 ? String(r[cTel] ?? '').trim() : '', fax: cFax >= 0 ? String(r[cFax] ?? '').trim() : '',
      })).filter(r => r.name)
      break
    }
    if (!found) { alert('「氏名」と「郵便番号」の見出しがあるシートが見つかりませんでした'); return }
    const have = new Set(rows.map(r => norm(r.name) + '|' + norm(r.postal_code)))
    const toAdd = found.filter(r => !have.has(norm(r.name) + '|' + norm(r.postal)))
    if (toAdd.length === 0) { alert(`${found.length}件ありましたが、すべて登録済みでした`); return }
    if (!confirm(`${found.length}件のうち、新しい${toAdd.length}件を取り込みます（登録済み${found.length - toAdd.length}件は飛ばします）。よろしいですか？`)) return
    const supabase = createClient()
    const { error } = await supabase.from('cover_letter_partners').insert(toAdd.map(r => ({
      name: r.name, honorific: /株式会社|有限会社|合同会社|法人|事務所|組合|協会|\(株\)|\(有\)|㈱|㈲/.test(r.name.normalize('NFKC')) ? '御中' : '様',
      postal_code: r.postal || null, address1: r.a1 || null, address2: r.a2 || null, tel: r.tel || null, fax: r.fax || null,
    })))
    if (error) { alert('取り込みエラー: ' + error.message); return }
    alert(`${toAdd.length}件取り込みました。敬称（御中・様）は名前から自動で付けたので、違うものは直してください。`)
    await load()
    onChanged?.()
  }

  const kw = norm(q)
  const shown = kw ? rows.filter(r => [r.name, r.address1, r.address2, r.postal_code, r.tel].some(t => norm(t).includes(kw))) : rows

  const editRow = (
    <tr className="bg-blue-50/50">
      <td className="px-2 py-1.5"><input className={ic} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="名前" autoFocus /></td>
      <td className="px-2 py-1.5"><select className={ic} value={form.honorific || ''} onChange={e => setForm(f => ({ ...f, honorific: e.target.value }))}>
        <option value="御中">御中</option><option value="様">様</option><option value="">（なし）</option></select></td>
      <td className="px-2 py-1.5"><input className={ic} value={form.postal_code || ''} onChange={e => setForm(f => ({ ...f, postal_code: e.target.value }))} placeholder="000-0000" /></td>
      <td className="px-2 py-1.5">
        <input className={ic} value={form.address1 || ''} onChange={e => setForm(f => ({ ...f, address1: e.target.value }))} placeholder="住所1" />
        <input className={ic + ' mt-1'} value={form.address2 || ''} onChange={e => setForm(f => ({ ...f, address2: e.target.value }))} placeholder="住所2（ビル名など）" />
      </td>
      <td className="px-2 py-1.5">
        <input className={ic} value={form.tel || ''} onChange={e => setForm(f => ({ ...f, tel: e.target.value }))} placeholder="TEL" />
        <input className={ic + ' mt-1'} value={form.fax || ''} onChange={e => setForm(f => ({ ...f, fax: e.target.value }))} placeholder="FAX" />
      </td>
      <td className="px-2 py-1.5"><input className={ic} value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="メモ" /></td>
      <td className="px-2 py-1.5 whitespace-nowrap">
        <button onClick={save} className="text-blue-600 hover:text-blue-800 mr-2" title="保存"><Save size={16} /></button>
        <button onClick={() => setEditId(null)} className="text-gray-400 hover:text-gray-600" title="やめる"><X size={16} /></button>
      </td>
    </tr>
  )

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm w-64" placeholder="名前・住所・電話で検索" value={q} onChange={e => setQ(e.target.value)} />
        <button onClick={() => startEdit(null)} className="flex items-center gap-1 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm"><Plus size={14} /> 追加</button>
        <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 px-3 py-1.5 border border-gray-300 hover:bg-gray-50 rounded-lg text-sm text-gray-700"><Upload size={14} /> Excelから取り込み</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.xlsm" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importExcel(f) }} />
        <span className="text-xs text-gray-400">「氏名」「郵便番号」「宛先１」「宛先２」の見出しのある表を読みます</span>
        <span className="ml-auto text-xs text-gray-400">{shown.length}件</span>
      </div>
      <div className="bg-white rounded-xl shadow overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500 border-b">
            <tr>
              <th className="px-2 py-2 text-left">名前</th>
              <th className="px-2 py-2 text-left w-24">敬称</th>
              <th className="px-2 py-2 text-left w-28">郵便番号</th>
              <th className="px-2 py-2 text-left">住所</th>
              <th className="px-2 py-2 text-left w-36">TEL・FAX</th>
              <th className="px-2 py-2 text-left w-40">メモ</th>
              <th className="w-16"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {editId === 'new' && editRow}
            {loading ? (
              <tr><td colSpan={7} className="text-center py-10 text-gray-400">読み込み中...</td></tr>
            ) : shown.length === 0 && editId !== 'new' ? (
              <tr><td colSpan={7} className="text-center py-10 text-gray-400">登録がありません</td></tr>
            ) : shown.map(p => editId === p.id ? <Fragment key={p.id}>{editRow}</Fragment> : (
              <tr key={p.id} className="hover:bg-gray-50 group cursor-pointer" onClick={() => startEdit(p)}>
                <td className="px-2 py-2 font-medium text-gray-800">{p.name}</td>
                <td className="px-2 py-2 text-gray-600">{p.honorific}</td>
                <td className="px-2 py-2 text-gray-600">{p.postal_code}</td>
                <td className="px-2 py-2 text-gray-600">{p.address1}{p.address2 ? <div className="text-xs text-gray-400">{p.address2}</div> : null}</td>
                <td className="px-2 py-2 text-gray-600 text-xs">{p.tel}{p.fax ? <div>FAX {p.fax}</div> : null}</td>
                <td className="px-2 py-2 text-gray-500 text-xs">{p.notes}</td>
                <td className="px-2 py-2 text-center">
                  <button onClick={e => { e.stopPropagation(); remove(p) }} className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500"><Trash2 size={15} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
