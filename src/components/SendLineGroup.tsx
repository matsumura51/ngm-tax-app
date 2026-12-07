'use client'

import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import LimitedInput from '@/components/LimitedInput'

// 送付先の宛先・住所の入力（1〜3行。各行19文字まで。「＋行を追加」で3行目）
export default function SendLineGroup({ title, hints, values, maxes, onChange, className, errorClassName, required, error }: {
  title: string                       // 送付先宛先／送付先住所
  hints: [string, string, string]     // 各行の説明（会社名・役職氏名…）
  values: (string | null | undefined)[]
  maxes: number[]
  onChange: (index: number, v: string) => void
  className: string
  errorClassName?: string
  required?: boolean
  error?: string
}) {
  const hasThird = !!(values[2] || '').trim()
  const [showThird, setShowThird] = useState(false)
  const third = hasThird || showThird
  const label = (i: number) => (
    <label className="block text-xs font-medium mb-1 text-red-600">
      {title}（{i + 1}行目{hints[i] ? `：${hints[i]}` : ''}）
      {required && i === 0 && <span className="text-red-500 ml-0.5">*</span>}
      <span className="ml-1 font-bold">※19文字まで</span>
    </label>
  )
  return (
    <div className="col-span-4 grid grid-cols-2 gap-4">
      {[0, 1].map(i => (
        <div key={i}>
          {label(i)}
          <LimitedInput className={i === 0 && error && errorClassName ? errorClassName : className} max={maxes[i]}
            value={values[i] || ''} onChange={v => onChange(i, v)} placeholder={i === 0 ? hints[0] : ''} />
          {i === 0 && error && <p className="text-xs text-red-500 mt-0.5">{error}</p>}
        </div>
      ))}
      {third ? (
        <div>
          {label(2)}
          <div className="flex items-center gap-1">
            <div className="flex-1">
              <LimitedInput className={className} max={maxes[2]} value={values[2] || ''} onChange={v => onChange(2, v)} />
            </div>
            <button type="button" title="3行目を消す" onClick={() => { onChange(2, ''); setShowThird(false) }}
              className="text-gray-300 hover:text-red-500 p-1"><X size={16} /></button>
          </div>
        </div>
      ) : (
        <div className="flex items-start">
          <button type="button" onClick={() => setShowThird(true)}
            className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 border border-dashed border-blue-300 rounded-lg px-3 py-1.5 hover:bg-blue-50">
            <Plus size={13} /> {title.replace('送付先', '')}の行を追加（3行目）
          </button>
        </div>
      )}
    </div>
  )
}
