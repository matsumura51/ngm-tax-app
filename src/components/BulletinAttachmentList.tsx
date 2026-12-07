'use client'

import { Download, Paperclip } from 'lucide-react'
import { createClient } from '@/lib/supabase'

export interface BulletinAttachment {
  id: string
  bulletin_id: string
  file_name: string
  file_path: string
  file_size: number | null
}

export function formatSize(bytes: number | null) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

// 掲示板の添付ファイル：名前を押すと開く（PDFは新しいタブで表示・Excel/Wordはダウンロード）、横のボタンで保存
export default function BulletinAttachmentList({ attachments }: { attachments: BulletinAttachment[] }) {
  if (!attachments.length) return null

  async function open(att: BulletinAttachment, download: boolean) {
    const isPdf = att.file_name.toLowerCase().endsWith('.pdf')
    // PDF を見るとき：新しいタブで表示（先に空のタブを開く。後から開くとポップアップが止められるため）
    if (!download && isPdf) {
      const w = window.open('', '_blank')
      const { data, error } = await createClient().storage.from('attachments').createSignedUrl(att.file_path, 60)
      if (error || !data) { w?.close(); alert('ファイルを開けませんでした: ' + (error?.message || '')); return }
      if (w) w.location.href = data.signedUrl
      return
    }
    // 保存するとき：いったん読み込んでから元のファイル名を付けて保存（保存先の名前は日本語を記号にしたものなので使わない）
    const { data, error } = await createClient().storage.from('attachments').download(att.file_path)
    if (error || !data) { alert('ダウンロードできませんでした: ' + (error?.message || '')); return }
    const url = URL.createObjectURL(data)
    const a = document.createElement('a')
    a.href = url
    a.download = att.file_name
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {attachments.map(att => (
        <span key={att.id} className="flex items-center text-xs bg-gray-50 text-gray-600 border border-gray-200 rounded-lg overflow-hidden">
          <button type="button" onClick={() => open(att, false)} title="開く"
            className="flex items-center gap-1 px-2 py-1 hover:bg-gray-100 hover:text-blue-700">
            <Paperclip size={11} className="text-gray-400" />
            <span className="underline-offset-2 hover:underline">{att.file_name}</span>
            {att.file_size ? <span className="text-gray-400">（{formatSize(att.file_size)}）</span> : null}
          </button>
          <button type="button" onClick={() => open(att, true)} title="ダウンロード（パソコンに保存）"
            className="px-1.5 py-1 border-l border-gray-200 hover:bg-gray-100 hover:text-blue-700">
            <Download size={12} />
          </button>
        </span>
      ))}
    </div>
  )
}
