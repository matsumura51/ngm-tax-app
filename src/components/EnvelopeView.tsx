'use client'

import { useLayoutEffect, useRef, useState } from 'react'

// 長3の窓付き封筒の絵に、送付状（Word）と同じ位置・大きさで〒・住所・宛先を表示する
const ENV_W = 235, ENV_H = 120     // 長3封筒（mm）
const WIN_W = 90, WIN_H = 45       // 窓の大きさ（mm）
const S = 3                        // 1mm を何pxで表示するか
const PT = 0.3528                  // 1pt = 0.3528mm
const LINE = 1.3                   // Word（ＭＳ 明朝・1行）の行の高さ ≒ 文字の大きさ×1.3

export default function EnvelopeView({ zip, addr, rec, aSize, rSize, top, left, warnings = [] }: {
  zip: string; addr: string[]; rec: string[]     // rec は敬称を付けた宛先の行
  aSize: number; rSize: number                   // 文字の大きさ（pt）
  top: number; left: number                      // 書き出しの位置（用紙の上端・左端から mm）
  warnings?: string[]
}) {
  const textRef = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState({ right: false, bottom: false })
  const winLeft = left - 3, winTop = top - 4     // 窓の左上（書き出し位置より少し左上）
  const key = JSON.stringify([zip, addr, rec, aSize, rSize, top, left])

  useLayoutEffect(() => {
    const box = textRef.current
    if (!box) return
    let maxRight = 0
    box.querySelectorAll<HTMLElement>('[data-line]').forEach(el => { maxRight = Math.max(maxRight, el.offsetLeft + el.offsetWidth) })
    setOverflow({
      right: box.offsetLeft + maxRight > (winLeft + WIN_W) * S + 1,
      bottom: box.offsetTop + box.offsetHeight > (winTop + WIN_H) * S + 1,
    })
  }, [key, winLeft, winTop])

  const line = (size: number, before = 0) => ({ fontSize: size * PT * S, lineHeight: `${size * LINE * PT * S}px`, marginTop: before * PT * S })
  const warn = [
    ...warnings,
    ...(overflow.right ? ['窓の右からはみ出しています。行を分けてください'] : []),
    ...(overflow.bottom ? ['窓の下からはみ出しています。行を減らしてください'] : []),
  ]
  return (
    <div>
      <div className="relative bg-amber-50 border border-amber-200 rounded shadow-inner overflow-hidden" style={{ width: ENV_W * S, height: ENV_H * S }}>
        <div className={`absolute bg-white border-2 ${warn.length ? 'border-red-400' : 'border-sky-300'} rounded-sm`}
          style={{ left: winLeft * S, top: winTop * S, width: WIN_W * S, height: WIN_H * S }} />
        <div ref={textRef} className="absolute whitespace-nowrap text-black"
          style={{ left: left * S, top: top * S, fontFamily: '"ＭＳ 明朝","MS Mincho","Yu Mincho",serif' }}>
          <div data-line style={line(aSize)} className="w-fit">{zip ? `〒${zip}` : ' '}</div>
          {addr.map((l, i) => <div key={'a' + i} data-line style={line(aSize)} className="w-fit">{l}</div>)}
          {rec.map((l, i) => <div key={'r' + i} data-line style={line(rSize, i === 0 ? 6 : 0)} className="w-fit">{l}</div>)}
        </div>
      </div>
      <div className="mt-3 text-xs space-y-1" style={{ maxWidth: ENV_W * S }}>
        {warn.length
          ? warn.map(w => <p key={w} className="text-red-600 font-bold">⚠ {w}</p>)
          : <p className="text-green-700 font-bold">✓ 窓の中に収まっています</p>}
        <p className="text-gray-500">
          送付状（窓付き封筒用）のWordと同じ位置・文字の大きさで表示しています（〒・住所・宛先の合計が6行以上なら少し小さくなります）。
          窓の位置は用紙の上から{top}mm・左から{left}mm です。実際の印刷とは少しずれることがあります。
        </p>
      </div>
    </div>
  )
}
