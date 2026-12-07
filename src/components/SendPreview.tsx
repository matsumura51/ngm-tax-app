'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { Eye, X } from 'lucide-react'
import { SendLinesClient, clientAddress, clientRecipient, lineMaxes, sendHonorific, charLen } from '@/lib/sendLines'

// 送付先プレビュー：長3の窓付き封筒に、送付状（Word）と同じ位置・大きさで〒・住所・宛先を表示する
const WINDOW_POS_KEY = 'coverLetter_windowPos'   // 送付状作成で決めた窓の位置（用紙の上端・左端から mm）
const ENV_W = 235, ENV_H = 120                     // 長3封筒（mm）
const WIN_W = 90, WIN_H = 45                       // 窓の大きさ（mm）
const S = 3                                        // 1mm を何pxで表示するか
const PT = 0.3528                                  // 1pt = 0.3528mm
const LINE = 1.3                                   // Word（ＭＳ 明朝・1行）の行の高さ ≒ 文字の大きさ×1.3

export default function SendPreview({ client }: { client: SendLinesClient }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 20, left: 25 })
  const [overflow, setOverflow] = useState({ right: false, bottom: false })
  const textRef = useRef<HTMLDivElement>(null)

  const r = clientRecipient(client), a = clientAddress(client)
  const zip = (a.postal || '').trim().replace(/^〒/, '')
  const recLines = r.lines.map((l, i, arr) => i === arr.length - 1 && r.honorific ? l + '　' + r.honorific : l)
  const small = 1 + a.lines.length + recLines.length >= 6
  const aSize = small ? 10 : 11, rSize = small ? 12 : 14

  // 19文字を超えている行
  const hon = sendHonorific(client)
  const rv = [client.send_recipient, client.send_recipient2, client.send_recipient3]
  const av = [client.send_address, client.send_address2, client.send_address3]
  const rm = lineMaxes(rv, hon)
  const over = [
    ...rv.map((v, i) => charLen((v || '').trim()) > rm[i] ? `宛先${i + 1}行目` : ''),
    ...av.map((v, i) => charLen((v || '').trim()) > 19 ? `住所${i + 1}行目` : ''),
  ].filter(Boolean)

  // 窓の左上（文字の書き出し位置より少し左上）
  const winLeft = pos.left - 3, winTop = pos.top - 4

  useLayoutEffect(() => {
    if (!open || !textRef.current) return
    const box = textRef.current
    const rightLimit = (winLeft + WIN_W) * S, bottomLimit = (winTop + WIN_H) * S
    let maxRight = 0
    box.querySelectorAll<HTMLElement>('[data-line]').forEach(el => { maxRight = Math.max(maxRight, el.offsetLeft + el.offsetWidth) })
    setOverflow({ right: box.offsetLeft + maxRight > rightLimit + 1, bottom: box.offsetTop + box.offsetHeight > bottomLimit + 1 })
  }, [open, winLeft, winTop, client, pos])

  function show() {
    try {
      const v = JSON.parse(localStorage.getItem(WINDOW_POS_KEY) || 'null')
      if (v && typeof v.top === 'number' && typeof v.left === 'number') setPos({ top: v.top, left: v.left })
    } catch { /* 既定のまま */ }
    setOpen(true)
  }

  const line = (size: number, before = 0) => ({ fontSize: size * PT * S, lineHeight: `${size * LINE * PT * S}px`, marginTop: before * PT * S })
  const warn = [
    ...(over.length ? [`19文字を超えています：${over.join('・')}`] : []),
    ...(overflow.right ? ['窓の右からはみ出しています。行を分けてください'] : []),
    ...(overflow.bottom ? ['窓の下からはみ出しています。行を減らしてください'] : []),
  ]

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
            {/* 封筒 */}
            <div className="relative bg-amber-50 border border-amber-200 rounded shadow-inner"
              style={{ width: ENV_W * S, height: ENV_H * S }}>
              {/* 窓 */}
              <div className={`absolute bg-white border-2 ${warn.length ? 'border-red-400' : 'border-sky-300'} rounded-sm`}
                style={{ left: winLeft * S, top: winTop * S, width: WIN_W * S, height: WIN_H * S }} />
              {/* 〒・住所・宛先（Word と同じ大きさ・行の高さ） */}
              <div ref={textRef} className="absolute whitespace-nowrap text-black"
                style={{ left: pos.left * S, top: pos.top * S, fontFamily: '"ＭＳ 明朝","MS Mincho","Yu Mincho",serif' }}>
                <div data-line style={line(aSize)} className="w-fit">{zip ? `〒${zip}` : ' '}</div>
                {a.lines.map((l, i) => <div key={'a' + i} data-line style={line(aSize)} className="w-fit">{l}</div>)}
                {recLines.map((l, i) => <div key={'r' + i} data-line style={line(rSize, i === 0 ? 6 : 0)} className="w-fit">{l}</div>)}
              </div>
            </div>
            <div className="mt-3 text-xs space-y-1 max-w-[705px]">
              {warn.length
                ? warn.map(w => <p key={w} className="text-red-600 font-bold">⚠ {w}</p>)
                : <p className="text-green-700 font-bold">✓ 窓の中に収まっています</p>}
              <p className="text-gray-500">
                送付状（窓付き封筒用）のWordと同じ位置・文字の大きさで表示しています（〒・住所・宛先の合計が6行以上なら少し小さくなります）。
                窓の位置は送付状作成の設定（用紙の上から{pos.top}mm・左から{pos.left}mm）を使っています。実際の印刷とは少しずれることがあります。
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
