'use client'

// 質問ごとの添付：質問の右に小さく並べ、押すと大きく表示。ファイルを選ぶ・ドラッグで追加
import { useEffect, useRef, useState } from 'react'
import { Paperclip, X, FileText, Download } from 'lucide-react'
import { QFile, QItem, uploadQFile, signedUrls, formatSize } from '@/lib/questionFiles'

// ページ側で使う：質問 i にファイルを足す
export function useItemFiles(setItems: React.Dispatch<React.SetStateAction<QItem[]>>) {
  const [busy, setBusy] = useState<Record<number, number>>({})
  async function addFiles(i: number, files: FileList | File[]) {
    const list = Array.from(files)
    if (!list.length) return
    setBusy(b => ({ ...b, [i]: (b[i] || 0) + list.length }))
    const done: QFile[] = []
    const errs: string[] = []
    const notes: string[] = []
    for (const f of list) {
      try { done.push(...await uploadQFile(f, notes)) } catch (e) { errs.push(`${f.name}：${e instanceof Error ? e.message : e}`) }
    }
    setBusy(b => { const n = { ...b }; n[i] = Math.max(0, (n[i] || 0) - list.length); if (!n[i]) delete n[i]; return n })
    if (done.length) setItems(prev => prev.map((it, idx) => idx === i ? { ...it, files: [...(it.files || []), ...done] } : it))
    if (errs.length) alert('添付できなかったファイルがあります\n' + errs.join('\n'))
    if (notes.length) alert(notes.join('\n'))
  }
  return { busy, addFiles }
}

export const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')

type Props = {
  files: QFile[]
  removed?: number        // 3か月たって消した数
  busy?: number
  onAdd: (files: FileList) => void
  onRemove: (path: string) => void
}

export default function QuestionItemFiles({ files, removed, busy, onAdd, onRemove }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [view, setView] = useState<QFile | null>(null)
  const key = files.map(f => f.path).join('|')

  useEffect(() => {
    const paths = files.filter(f => f.kind !== 'other').map(f => f.path)
    if (!paths.length) return
    let alive = true
    signedUrls(paths).then(u => { if (alive) setUrls(u) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  async function openOther(f: QFile) {
    const u = (await signedUrls([f.path]))[f.path]
    if (u) window.open(u, '_blank')
  }

  return (
    <div className="w-32 flex-shrink-0 space-y-1.5">
      {files.map(f => (
        <div key={f.path} className="relative group">
          {f.kind === 'image' ? (
            <button type="button" onClick={() => setView(f)} title={`${f.name}（押すと大きく表示）`}
              className="block w-full border border-gray-200 rounded-md overflow-hidden bg-white hover:ring-2 hover:ring-indigo-300">
              {urls[f.path]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={urls[f.path]} alt={f.name} className="w-full h-20 object-cover" />
                : <div className="h-20 flex items-center justify-center text-[10px] text-gray-400">読み込み中</div>}
            </button>
          ) : (
            <button type="button" onClick={() => f.kind === 'pdf' ? setView(f) : openOther(f)} title={f.name}
              className="w-full flex items-center gap-1 text-[11px] text-left px-1.5 py-1.5 border border-gray-200 rounded-md bg-white hover:bg-indigo-50">
              <FileText size={13} className="text-rose-500 flex-shrink-0" />
              <span className="truncate">{f.name}</span>
            </button>
          )}
          <button type="button" onClick={() => { if (confirm(`「${f.name}」を外しますか？（保存すると削除されます）`)) onRemove(f.path) }}
            title="外す" className="absolute -top-1.5 -right-1.5 hidden group-hover:flex w-4 h-4 items-center justify-center rounded-full bg-gray-600 text-white">
            <X size={10} />
          </button>
        </div>
      ))}
      {!!busy && <div className="text-[11px] text-indigo-600">添付中…（{busy}件）</div>}
      {!!removed && !files.length && <div className="text-[10px] text-gray-400 leading-tight">添付{removed}件は登録から3か月たったため削除しました</div>}
      <button type="button" onClick={() => inputRef.current?.click()} title="レシートなどを添付（ここにドラッグしても追加できます）"
        className="w-full flex items-center justify-center gap-1 text-[11px] py-1 border border-dashed border-gray-300 rounded-md text-gray-500 hover:bg-white hover:text-indigo-600">
        <Paperclip size={11} /> 添付
      </button>
      <input ref={inputRef} type="file" multiple accept="image/*,application/pdf" className="hidden"
        onChange={e => { if (e.target.files?.length) onAdd(e.target.files); e.target.value = '' }} />

      {view && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) setView(null) }}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-5xl h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-2 border-b text-sm">
              <span className="truncate">{view.name}<span className="text-gray-400 ml-2">{formatSize(view.size)}</span></span>
              <div className="flex items-center gap-3">
                {urls[view.path] && <a href={urls[view.path]} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-indigo-600 hover:underline"><Download size={13} /> 新しいタブで開く</a>}
                <button onClick={() => setView(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
              </div>
            </div>
            <div className="flex-1 min-h-0 bg-gray-100 flex items-center justify-center">
              {!urls[view.path] ? <span className="text-gray-400 text-sm">読み込み中...</span>
                : view.kind === 'pdf' ? <iframe src={urls[view.path]} className="w-full h-full" title={view.name} />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={urls[view.path]} alt={view.name} className="max-w-full max-h-full object-contain" />}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
