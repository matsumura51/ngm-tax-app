// 質問事項の質問ごとの添付（レシートなど）。画像は長い辺 1600px の JPEG に縮めてから保存する
import { createClient } from '@/lib/supabase'

export type QFile = {
  path: string            // storage(attachments) のパス。qitems/ の直下
  name: string            // 元のファイル名
  size: number
  kind: 'image' | 'pdf' | 'other'
  w?: number; h?: number  // 画像の大きさ（px）
  mm?: number             // 顧問先回答用に出すときの横幅（mm）
}
export type QItem = { text: string; answered: boolean; answer: string; files?: QFile[]; filesRemoved?: number }

export const BUCKET = 'attachments'
export const QFILE_DIR = 'qitems'
export const DEFAULT_MM = 50
export const KEEP_MONTHS = 3

const MAX_SIDE = 1600

async function shrink(file: File): Promise<{ blob: Blob; w: number; h: number } | null> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return null
  try {
    const bmp = await createImageBitmap(file)
    const r = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * r), h = Math.round(bmp.height * r)
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)   // 透明部分を白に（JPEG は黒くなるため）
    g.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.82))
    return blob ? { blob, w, h } : null
  } catch { return null }   // HEIC など読めない画像はそのまま保存
}

// 1ファイルを保存して QFile を返す
export async function uploadQFile(file: File): Promise<QFile> {
  const rand = Math.random().toString(36).slice(2, 8)
  const s = await shrink(file)
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  const ext = s ? 'jpg' : ((file.name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || 'bin').toLowerCase())
  const path = `${QFILE_DIR}/${Date.now()}_${rand}.${ext}`
  const body = s ? s.blob : file
  const { error } = await createClient().storage.from(BUCKET).upload(path, body, { contentType: s ? 'image/jpeg' : (file.type || undefined) })
  if (error) throw new Error(error.message)
  const name = s ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name
  if (s) return { path, name, size: s.blob.size, kind: 'image', w: s.w, h: s.h, mm: DEFAULT_MM }
  return { path, name, size: file.size, kind: isPdf ? 'pdf' : 'other' }
}

// 表示用の一時URL（1時間）。同じパスはまとめて取り、しばらく使い回す
const urlCache = new Map<string, { url: string; exp: number }>()
export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now()
  const out: Record<string, string> = {}
  const need: string[] = []
  for (const p of new Set(paths)) {
    const c = urlCache.get(p)
    if (c && c.exp > now) out[p] = c.url; else need.push(p)
  }
  if (need.length) {
    const { data } = await createClient().storage.from(BUCKET).createSignedUrls(need, 3600)
    for (const d of data || []) {
      if (d.path && d.signedUrl) { out[d.path] = d.signedUrl; urlCache.set(d.path, { url: d.signedUrl, exp: now + 50 * 60 * 1000 }) }
    }
  }
  return out
}

export const filePaths = (items: QItem[]) => items.flatMap(it => (it.files || []).map(f => f.path))

// 保存の後：前の状態にあって今はない添付を消す
export async function removeDropped(before: string[], after: string[]) {
  const keep = new Set(after)
  const drop = before.filter(p => !keep.has(p))
  if (drop.length) await createClient().storage.from(BUCKET).remove(drop)
}

export function formatSize(bytes: number | null | undefined) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

// 登録から3か月たった添付の片付けを頼む（1日1回まで。失敗しても気にしない）
export function requestCleanup() {
  try {
    const key = 'qfile_cleanup_at'
    const today = new Date().toISOString().slice(0, 10)
    if (localStorage.getItem(key) === today) return
    localStorage.setItem(key, today)
    fetch('/api/question-files/cleanup', { method: 'POST' }).catch(() => {})
  } catch { /* ignore */ }
}
