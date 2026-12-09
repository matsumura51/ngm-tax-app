// 質問事項の定型文の追加・変更・削除・並べ替え（管理者だけ）。読むのは画面から直接（ログインしていれば誰でも）
import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/apiAuth'
import { createClient } from '@supabase/supabase-js'

type Body =
  | { op: 'save'; id?: string; category: string; title?: string; body: string; sort_order?: number }
  | { op: 'delete'; id: string }
  | { op: 'order'; ids: string[] }

export async function POST(req: NextRequest) {
  const me = await requireUser(req, true)
  if (me instanceof NextResponse) return me
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const b = await req.json() as Body

  if (b.op === 'save') {
    const category = String(b.category || '').trim() || 'その他'
    const body = String(b.body || '').trim()
    const title = String(b.title || '').trim()
    if (!body) return NextResponse.json({ error: '文を入力してください' }, { status: 400 })
    if (b.id) {
      const { error } = await db.from('question_templates').update({ category, title, body }).eq('id', b.id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    } else {
      const { data: last } = await db.from('question_templates').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle()
      const { error } = await db.from('question_templates').insert({ category, title, body, sort_order: (last?.sort_order ?? 0) + 10 })
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
  } else if (b.op === 'delete') {
    const { error } = await db.from('question_templates').delete().eq('id', b.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  } else if (b.op === 'order') {
    for (let i = 0; i < b.ids.length; i++) {
      const { error } = await db.from('question_templates').update({ sort_order: (i + 1) * 10 }).eq('id', b.ids[i])
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
  } else {
    return NextResponse.json({ error: '不明な操作です' }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
