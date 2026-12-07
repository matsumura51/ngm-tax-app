'use client'

import { useState } from 'react'
import { Eye, X } from 'lucide-react'
import { SendLinesClient, clientAddress, clientRecipient, lineMaxes, sendHonorific, charLen } from '@/lib/sendLines'
import EnvelopeView from '@/components/EnvelopeView'

// 送付先プレビュー（顧客カルテ）：長3の窓付き封筒に、送付状と同じ位置・大きさで表示する
const WINDOW_POS_KEY = 'coverLetter_windowPos'   // 送付状作成で決めた窓の位置（用紙の上端・左端から mm）

export default function SendPreview({ client }: { client: SendLinesClient }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 20, left: 25 })

  const r = clientRecipient(client), a = clientAddress(client)
  const zip = (a.postal || '').trim().replace(/^〒/, '')
  const rec = r.lines.map((l, i, arr) => i === arr.length - 1 && r.honorific ? l + '　' + r.honorific : l)
  const small = 1 + a.lines.length + rec.length >= 6

  // 19文字を超えている行
  const rv = [client.send_recipient, client.send_recipient2, client.send_recipient3]
  const av = [client.send_address, client.send_address2, client.send_address3]
  const rm = lineMaxes(rv, sendHonorific(client))
  const over = [
    ...rv.map((v, i) => charLen((v || '').trim()) > rm[i] ? `宛先${i + 1}行目` : ''),
    ...av.map((v, i) => charLen((v || '').trim()) > 19 ? `住所${i + 1}行目` : ''),
  ].filter(Boolean)

  function show() {
    try {
      const v = JSON.parse(localStorage.getItem(WINDOW_POS_KEY) || 'null')
      if (v && typeof v.top === 'number' && typeof v.left === 'number') setPos({ top: v.top, left: v.left })
    } catch { /* 既定のまま */ }
    setOpen(true)
  }

  return (
    <>
      <button type="button" onClick={show}
        className="flex items-center gap-1 text-xs text-white bg-blue-600 hover:bg-blue-700 rounded-lg px-3 py-1.5">
        <Eye size={13} /> 送付先プレビュー
      </button>
      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-xl shadow-xl p-5 max-w-full overflow-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-gray-800">送付先プレビュー（長3の窓付き封筒）</h3>
              <button type="button" onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
            </div>
            <EnvelopeView zip={zip} addr={a.lines} rec={rec} aSize={small ? 10 : 11} rSize={small ? 12 : 14}
              top={pos.top} left={pos.left} warnings={over.length ? [`19文字を超えています：${over.join('・')}`] : []} />
          </div>
        </div>
      )}
    </>
  )
}
