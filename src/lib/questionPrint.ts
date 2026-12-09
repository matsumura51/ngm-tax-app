// 質問事項の事務所用の印刷。添付画像は質問の下の欄に置き、プレビューでマウスで動かした位置（x, y mm）があればそこに置く
import type { QFile, QItem } from '@/lib/questionFiles'
import { DEFAULT_MM } from '@/lib/questionFiles'

export type PrintInfo = { clientName: string; processMonth: string; questionDate: string; questioner: string; category: string }

export const AREA_W = 160   // 画像を置ける横幅（mm）。A4・余白15mm・左の字下げを引いた分
const GAP = 2

export type Placed = { f: QFile; x: number; y: number; w: number; h: number }

// 画像の置き場所：動かしたものはその位置、ほかは左から順に並べ、はみ出したら次の段へ
export function placeImages(files: QFile[] | undefined): { list: Placed[]; height: number } {
  const imgs = (files || []).filter(f => f.kind === 'image')
  const list: Placed[] = []
  let x = 0, y = 0, rowH = 0
  for (const f of imgs) {
    const w = Math.min(f.mm || DEFAULT_MM, AREA_W)
    const h = f.w && f.h ? w * f.h / f.w : w
    if (f.x != null && f.y != null) { list.push({ f, x: f.x, y: f.y, w, h }); continue }
    if (x > 0 && x + w > AREA_W) { x = 0; y += rowH + GAP; rowH = 0 }
    list.push({ f, x, y, w, h })
    x += w + GAP
    rowH = Math.max(rowH, h)
  }
  const height = Math.max(0, ...list.map(p => p.y + p.h))
  return { list, height }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function buildOfficePrintHtml(info: PrintInfo, items: QItem[], urls: Record<string, string>, scale: number): string {
  const fs = (px: number) => `${Math.round(px * scale * 10) / 10}px`
  const rows = items.filter(it => it.text.trim()).map(it => {
    const box = it.answered ? '☑' : '☐'
    const text = esc(it.text).replace(/\n/g, '<br>')
    const answer = it.answer ? `<div style="margin-left:24px;margin-top:4px;font-size:${fs(11)};color:#555">→ ${esc(it.answer).replace(/\n/g, '<br>')}</div>` : ''
    const { list, height } = placeImages(it.files)
    const shown = list.filter(p => urls[p.f.path])
    const pics = shown.length
      ? `<div style="position:relative;margin:6px 0 0 24px;height:${height.toFixed(1)}mm">${shown.map(p =>
          `<img src="${esc(urls[p.f.path])}" style="position:absolute;left:${p.x.toFixed(1)}mm;top:${p.y.toFixed(1)}mm;width:${p.w.toFixed(1)}mm;border:1px solid #ccc">`).join('')}</div>`
      : ''
    const others = (it.files || []).filter(f => f.kind !== 'image')
    const note = others.length ? `<div style="margin-left:24px;font-size:${fs(10)};color:#666">添付：${others.map(f => esc(f.name)).join('、')}</div>` : ''
    return `<div style="margin-bottom:18px;page-break-inside:avoid">
      <div style="display:flex;gap:8px;align-items:flex-start">
        <span style="font-size:${fs(15)};flex-shrink:0;line-height:1.4">${box}</span>
        <span style="font-size:${fs(12)};line-height:1.6">${text}</span>
      </div>${answer}${pics}${note}
      <div style="margin-top:8px;margin-left:24px"><div style="height:${fs(24)}"></div></div>
    </div>`
  }).join('')

  return `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8">
<title>質問事項 ${esc(info.clientName)}</title>
<style>
body{font-family:'Hiragino Kaku Gothic ProN','Meiryo',sans-serif;margin:20px;color:#333}
h1{font-size:${fs(15)};margin-bottom:4px}
.meta{font-size:${fs(11)};color:#666;margin-bottom:16px}
.section-title{font-size:${fs(11)};font-weight:bold;color:#444;margin-bottom:10px;padding-bottom:4px;border-bottom:1px solid #eee}
@media print{@page{margin:15mm}}
</style></head><body>
<h1>質問事項　${esc(info.clientName)}</h1>
<div class="meta">
  処理月：${esc(info.processMonth)}　／　質問日：${esc(info.questionDate)}　／　質問者：${esc(info.questioner)}　／　区分：${esc(info.category)}
</div>
<div class="section-title">確認事項</div>
${rows}
<script>window.onload=function(){window.print()}<\/script>
</body></html>`
}

// 印刷の画面を開く（クリックの処理の中ですぐ呼ぶこと）
export function openOfficePrint(info: PrintInfo, items: QItem[], urls: Record<string, string>, scale: number) {
  const w = window.open('', '_blank')
  if (!w) { alert('印刷用の画面を開けませんでした。ブラウザのポップアップを許可してください'); return }
  w.document.write(buildOfficePrintHtml(info, items, urls, scale))
  w.document.close()
}
