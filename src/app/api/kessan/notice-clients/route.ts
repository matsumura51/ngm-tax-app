// 決算のお知らせskill（VPS）用の読み取り口：その月が決算月で「申告のお知らせ送付＝有」の法人と、送付状の宛先・住所の行を返す
// ログインの代わりに合言葉（KESSAN_API_KEY）で確かめる。返すのは送付状に必要な項目だけ
import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { serviceClient } from '@/lib/googleDrive'
import { SEND_LINE_MAX, charLen, sendHonorific, sendRecipientLines, splitAddressLine, splitRecipient, splitTrailingHonorific } from '@/lib/sendLines'

function keyOk(req: NextRequest): boolean {
  const want = process.env.KESSAN_API_KEY || ''
  const got = req.headers.get('x-kessan-key') || ''
  if (want.length < 32 || got.length !== want.length) return false
  return timingSafeEqual(Buffer.from(got), Buffer.from(want))
}

type Row = {
  code: string; name: string; entity_type: string | null; fiscal_month: number | null; primary_staff: string | null
  send_postal_code: string | null; send_address: string | null; send_address2: string | null
  send_recipient: string | null; send_recipient2: string | null; send_honorific: string | null
  postal_code: string | null; address: string | null
}

export async function GET(req: NextRequest) {
  if (!process.env.KESSAN_API_KEY) return NextResponse.json({ error: '業務管理アプリの設定（KESSAN_API_KEY）がまだです' }, { status: 503 })
  if (!keyOk(req)) return NextResponse.json({ error: '合言葉が違います' }, { status: 401 })
  const month = Number(req.nextUrl.searchParams.get('month'))
  if (!Number.isInteger(month) || month < 1 || month > 12) return NextResponse.json({ error: '月（1〜12）がありません' }, { status: 400 })

  const db = serviceClient()
  const { data, error } = await db.from('clients')
    .select('code, name, entity_type, fiscal_month, primary_staff, send_postal_code, send_address, send_address2, send_recipient, send_recipient2, send_honorific, postal_code, address')
    .eq('fiscal_month', month).eq('notification_send', '有').is('contract_end_date', null)
    .order('code')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const clients = ((data ?? []) as Row[])
    .filter(c => !(c.entity_type || '').includes('個人'))   // 個人の「有」は確定申告のお知らせ
    .map(c => {
      let lines = sendRecipientLines(c), honorific = sendHonorific(c)
      if (!c.send_recipient2 && c.send_recipient?.trim()) {   // 2行に分ける前の書き方
        const [r, h] = splitTrailingHonorific(c.send_recipient)
        lines = splitRecipient(r).filter(Boolean)
        if (h && !c.send_honorific) honorific = h
      }
      const recipient = lines.map((l, i) => i === lines.length - 1 && honorific ? `${l}　${honorific}` : l)
      const useSend = !!(c.send_address || c.send_postal_code)
      const address = (useSend
        ? (c.send_address2 ? [c.send_address || '', c.send_address2] : splitAddressLine(c.send_address))
        : splitAddressLine(c.address)).filter(Boolean)
      const over = [...recipient, ...address].some(l => charLen(l) > SEND_LINE_MAX)
      return {
        code: c.code, name: c.name, staff: c.primary_staff,
        postal_code: (useSend ? c.send_postal_code : c.postal_code) || '',
        recipient_lines: recipient, address_lines: address, over_19: over,
      }
    })
  return NextResponse.json({ month, clients })
}
