'use client'

import { useRef, useState } from 'react'

// ドラッグ＆ドロップでファイルを受け取る。bind(枠の名前, 受け取る処理) を枠の div に渡す。
// accept（'.xlsx,.pdf' の形）に無い種類は受け付けずに知らせる
export function useFileDrop(accept: string) {
  const [over, setOver] = useState<string | null>(null)
  const depth = useRef(0)
  const exts = accept.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  const okFile = (f: File) => exts.length === 0 || exts.some(e => f.name.toLowerCase().endsWith(e))
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')

  function bind(key: string, onFiles: (files: File[]) => void) {
    return {
      onDragEnter: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth.current++; setOver(key) },
      onDragOver: (e: React.DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy' },
      onDragLeave: (e: React.DragEvent) => { if (!hasFiles(e)) return; depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setOver(null) },
      onDrop: (e: React.DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault(); depth.current = 0; setOver(null)
        const files = Array.from(e.dataTransfer.files || [])
        const bad = files.filter(f => !okFile(f))
        if (bad.length) alert(`次のファイルは添付できない種類です（${exts.join('・')} のみ）：\n・${bad.map(f => f.name).join('\n・')}`)
        const good = files.filter(okFile)
        if (good.length) onFiles(good)
      },
    }
  }
  // 枠の見た目（ファイルを持ってきている間は色を変える）
  const cls = (key: string) => `rounded-lg border-2 border-dashed p-2 transition ${over === key ? 'border-amber-400 bg-amber-50' : 'border-gray-200'}`
  return { bind, cls, over }
}
