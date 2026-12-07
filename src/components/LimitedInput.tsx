'use client'

import { charLen } from '@/lib/sendLines'

// 文字数に上限がある入力欄（右端に「12/19」。超えていたら赤）
export default function LimitedInput({ value, onChange, max, className = '', placeholder }: {
  value: string; onChange: (v: string) => void; max: number; className?: string; placeholder?: string
}) {
  const n = charLen(value)
  const over = n > max
  return (
    <div className="relative">
      <input className={`${className} pr-14 ${over ? 'border-red-400 bg-red-50' : ''}`} value={value} placeholder={placeholder}
        onChange={e => {
          const v = e.target.value
          // 上限を超える入力は受け付けない（もともと超えている値を減らすのは可）
          if (charLen(v) > max && charLen(v) >= n) return
          onChange(v)
        }} />
      <span className={`absolute right-2 top-1/2 -translate-y-1/2 text-[11px] ${over ? 'text-red-600 font-bold' : 'text-gray-400'}`}>{n}/{max}</span>
    </div>
  )
}
