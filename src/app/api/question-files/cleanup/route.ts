// 質問事項の質問ごとの添付の片付け
// ・質問事項の登録から3か月たったものは、添付を消して質問事項からも外す（質問の文・回答は残る）
// ・どの質問事項にも使われていない添付（保存せずに閉じた分など）は1日たったら消す
import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/apiAuth'
import { createClient } from '@supabase/supabase-js'

const BUCKET = 'attachments'
const DIR = 'qitems'
const KEEP_MONTHS = 3

type F = { path: string }
type Item = { files?: F[]; filesRemoved?: number; [k: string]: unknown }

export async function POST(req: NextRequest) {
  const me = await requireUser(req)
  if (me instanceof NextResponse) return me
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

  const limit = new Date()
  limit.setMonth(limit.getMonth() - KEEP_MONTHS)

  // 添付のある質問事項
  const rows: { id: string; created_at: string; content: string }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('client_questions').select('id, created_at, content')
      .like('content', `%"${DIR}/%`).order('id').range(from, from + 999)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    rows.push(...(data || []))
    if (!data || data.length < 1000) break
  }

  const used = new Set<string>()
  const expired: string[] = []
  let updated = 0
  for (const r of rows) {
    let items: Item[]
    try { items = JSON.parse(r.content) } catch { continue }
    if (!Array.isArray(items)) continue
    if (new Date(r.created_at) < limit) {
      let changed = false
      const next = items.map(it => {
        if (!it.files?.length) return it
        changed = true
        expired.push(...it.files.map(f => f.path))
        return { ...it, files: [], filesRemoved: (it.filesRemoved || 0) + it.files.length }
      })
      if (changed) {
        const { error } = await db.from('client_questions').update({ content: JSON.stringify(next) }).eq('id', r.id)
        if (!error) updated++
      }
    } else {
      for (const it of items) for (const f of it.files || []) used.add(f.path)
    }
  }

  // 保存庫の qitems/ の中で、使われていない1日以上前のもの
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000
  const orphans: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(BUCKET).list(DIR, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) break
    for (const o of data || []) {
      const p = `${DIR}/${o.name}`
      const t = o.created_at ? new Date(o.created_at).getTime() : 0
      if (!used.has(p) && t && t < dayAgo) orphans.push(p)
    }
    if (!data || data.length < 1000) break
  }

  const del = [...new Set([...expired, ...orphans])]
  for (let i = 0; i < del.length; i += 100) await db.storage.from(BUCKET).remove(del.slice(i, i + 100))
  return NextResponse.json({ updated, removed: del.length })
}
