// 質問事項の質問ごとの添付（レシートなど）。画像は長い辺 1600px の JPEG に縮めてから保存する
import { createClient } from '@/lib/supabase'

export type QFile = {
  path: string            // storage(attachments) のパス。qitems/ の直下
  name: string            // 元のファイル名
  size: number
  kind: 'image' | 'pdf' | 'other'
  w?: number; h?: number  // 画像の大きさ（px）
  mm?: number             // 印刷・Excel に出すときの横幅（mm）。事務所用・顧問先回答用で共通
  x?: number; y?: number  // 事務所用の印刷で、プレビューでマウスで動かした位置（mm）
}
// status：質問ごとのステータス（doing＝対応中・waiting＝先方待ち。回答済みにすると外す）
export type QStatus = 'doing' | 'waiting'
export type QItem = { text: string; answered: boolean; answer: string; files?: QFile[]; filesRemoved?: number; status?: QStatus }

export const BUCKET = 'attachments'
export const QFILE_DIR = 'qitems'
export const DEFAULT_MM = 50
export const KEEP_MONTHS = 3

const MAX_SIDE = 1600
export const PDF_MAX_PAGES = 10

// canvas → 長い辺 1600px の JPEG
async function canvasToJpeg(src: CanvasImageSource, sw: number, sh: number): Promise<{ blob: Blob; w: number; h: number } | null> {
  const r = Math.min(1, MAX_SIDE / Math.max(sw, sh))
  const w = Math.round(sw * r), h = Math.round(sh * r)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)   // 透明部分を白に（JPEG は黒くなるため）
  g.drawImage(src, 0, 0, w, h)
  const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.82))
  return blob ? { blob, w, h } : null
}

async function shrink(file: File): Promise<{ blob: Blob; w: number; h: number } | null> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return null
  try {
    const bmp = await createImageBitmap(file)
    const out = await canvasToJpeg(bmp, bmp.width, bmp.height)
    bmp.close()
    return out
  } catch { return null }   // HEIC など読めない画像はそのまま保存
}

// PDF の各ページを画像に（最初の10ページまで）。読めなければ null
async function pdfPages(file: File): Promise<{ pages: { blob: Blob; w: number; h: number }[]; total: number } | null> {
  try {
    const pdfjs = await import('pdfjs-dist')
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'   // public に置いた同じ版の worker
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
    const doc = await task.promise
    const pages: { blob: Blob; w: number; h: number }[] = []
    for (let n = 1; n <= Math.min(doc.numPages, PDF_MAX_PAGES); n++) {
      const page = await doc.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) })
      const c = document.createElement('canvas')
      c.width = Math.round(vp.width); c.height = Math.round(vp.height)
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
      await page.render({ canvasContext: g, canvas: c, viewport: vp }).promise
      const out = await canvasToJpeg(c, c.width, c.height)
      if (out) pages.push(out)
      page.cleanup()
    }
    const total = doc.numPages
    await task.destroy()
    return pages.length ? { pages, total } : null
  } catch { return null }
}

async function put(body: Blob | File, ext: string, contentType?: string): Promise<string> {
  const rand = Math.random().toString(36).slice(2, 8)
  const path = `${QFILE_DIR}/${Date.now()}_${rand}.${ext}`
  const { error } = await createClient().storage.from(BUCKET).upload(path, body, { contentType })
  if (error) throw new Error(error.message)
  return path
}

// 1ファイルを保存して QFile を返す。PDF はページごとの画像（元の PDF は残さない）。
// notes には「11ページ目以降は入れていません」などの知らせを入れる
export async function uploadQFile(file: File, notes: string[] = []): Promise<QFile[]> {
  const base = file.name.replace(/\.[^.]+$/, '')
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (isPdf) {
    const r = await pdfPages(file)
    if (r) {
      if (r.total > PDF_MAX_PAGES) notes.push(`「${file.name}」は${r.total}ページあるため、最初の${PDF_MAX_PAGES}ページだけ添付しました`)
      const out: QFile[] = []
      for (let i = 0; i < r.pages.length; i++) {
        const pg = r.pages[i]
        const path = await put(pg.blob, 'jpg', 'image/jpeg')
        out.push({ path, name: r.pages.length > 1 ? `${base}_${i + 1}ページ.jpg` : `${base}.jpg`, size: pg.blob.size, kind: 'image', w: pg.w, h: pg.h, mm: DEFAULT_MM })
      }
      return out
    }
    notes.push(`「${file.name}」は画像にできなかったため、PDFのまま添付しました`)
  }
  const s = await shrink(file)
  if (s) {
    const path = await put(s.blob, 'jpg', 'image/jpeg')
    return [{ path, name: `${base}.jpg`, size: s.blob.size, kind: 'image', w: s.w, h: s.h, mm: DEFAULT_MM }]
  }
  const ext = (file.name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || 'bin').toLowerCase()
  const path = await put(file, ext, file.type || undefined)
  return [{ path, name: file.name, size: file.size, kind: isPdf ? 'pdf' : 'other' }]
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
