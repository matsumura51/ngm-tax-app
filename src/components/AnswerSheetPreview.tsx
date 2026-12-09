'use client'

// 添付画像のある質問事項を出す前のプレビュー。画像の大きさを変える（事務所用・顧問先回答用で共通）
// mode='answer'：顧問先回答用（画像は質問の横）→ PDF（印刷画面）・Excel
// mode='office'：事務所用（画像は質問の下・マウスで動かせる）→ 印刷・Excel
import { useEffect, useMemo, useRef, useState } from 'react'
import { X, FileText, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { QFile, QItem, BUCKET, signedUrls } from '@/lib/questionFiles'
import { openAnswerSheetPrint, imgsOf, DEF_MM, QExcelInfo } from '@/lib/questionExcel'
import { placeImages, openOfficePrint, AREA_W } from '@/lib/questionPrint'
import { OFFICE } from '@/lib/coverLetter'

type Props = {
  mode: 'answer' | 'office'
  info: QExcelInfo
  items: QItem[]
  sender: string
  printScale?: number
  setItems: React.Dispatch<React.SetStateAction<QItem[]>>
  onClose: () => void
}

const MIN = 20, MAX = 120
const PXMM = 96 / 25.4

export default function AnswerSheetPreview({ mode, info, items, sender, printScale = 1, setItems, onClose }: Props) {
  const list = useMemo(() => items.filter(it => it.text.trim() && (mode === 'office' || !it.answered)), [items, mode])
  const paths = useMemo(() => list.flatMap(it => imgsOf(it).map(f => f.path)), [list])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(DEF_MM)

  useEffect(() => { if (paths.length) signedUrls(paths).then(setUrls) }, [paths.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  const patchFiles = (fn: (f: QFile) => QFile) =>
    setItems(prev => prev.map(it => it.files?.length ? { ...it, files: it.files.map(fn) } : it))
  const setMm = (path: string | null, mm: number) =>
    patchFiles(f => f.kind === 'image' && (path === null || f.path === path) ? { ...f, mm } : f)
  const resetPos = () => patchFiles(f => ({ ...f, x: undefined, y: undefined }))

  function print() {
    if (mode === 'office') openOfficePrint(info, list, urls, printScale)
    else openAnswerSheetPrint(info, list, sender, urls)
  }

  async function excel() {
    setBusy(true)
    try {
      const images: Record<string, ArrayBuffer> = {}
      const supabase = createClient()
      for (const p of paths) {
        const { data, error } = await supabase.storage.from(BUCKET).download(p)
        if (error || !data) throw new Error(`画像を読めませんでした（${error?.message || p}）`)
        images[p] = await data.arrayBuffer()
      }
      const m = await import('@/lib/questionExcel')
      if (mode === 'office') await m.downloadQuestionExcel(info, list, images)
      else await m.downloadQuestionAnswerSheet(info, list, sender, images)
    } catch (e) {
      alert('Excelの作成に失敗しました: ' + (e instanceof Error ? e.message : String(e)))
    }
    setBusy(false)
  }

  // 事務所用：画像をマウスで動かす
  const drag = useRef<{ path: string; sx: number; sy: number; x0: number; y0: number; w: number } | null>(null)
  function startDrag(e: React.PointerEvent, it: QItem, path: string) {
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    e.preventDefault()
    const placed = placeImages(it.files).list
    const me = placed.find(p => p.f.path === path)
    if (!me) return
    // その質問の画像を今の位置で固定してから動かす（ほかの画像が勝手に並び替わらないように）
    const pos = new Map(placed.map(p => [p.f.path, p]))
    patchFiles(f => { const p = pos.get(f.path); return p && (f.x == null || f.y == null) ? { ...f, x: p.x, y: p.y } : f })
    drag.current = { path, sx: e.clientX, sy: e.clientY, x0: me.x, y0: me.y, w: me.w }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function moveDrag(e: React.PointerEvent) {
    const d = drag.current
    if (!d) return
    const x = Math.min(Math.max(0, d.x0 + (e.clientX - d.sx) / PXMM), Math.max(0, AREA_W - d.w))
    const y = Math.min(Math.max(-40, d.y0 + (e.clientY - d.sy) / PXMM), 250)
    patchFiles(f => f.path === d.path ? { ...f, x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 } : f)
  }
  const endDrag = () => { drag.current = null }

  const fs = (px: number) => `${Math.round(px * printScale * 10) / 10}px`
  const today = new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex flex-col">
      <div className="bg-gray-800 text-white px-4 py-2 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-bold">{mode === 'office' ? '事務所用のプレビュー' : '顧問先回答用のプレビュー'}</span>
        {paths.length > 0 && (
          <label className="flex items-center gap-2">
            すべての画像の大きさ
            <input type="range" min={MIN} max={MAX} value={all} onChange={e => { const v = Number(e.target.value); setAll(v); setMm(null, v) }} />
            <span className="w-12">{all}mm</span>
          </label>
        )}
        {mode === 'office' && (
          <button onClick={resetPos} className="flex items-center gap-1 px-2 py-1 border border-gray-500 rounded hover:bg-gray-700"><RotateCcw size={13} /> 位置を元に戻す</button>
        )}
        <span className="text-gray-300 text-xs">
          {mode === 'office' ? '画像はマウスで動かせます。大きさは画像の下のつまみで変えられます' : '画像ごとの大きさは、画像の下のつまみで変えられます'}（保存すると覚えます）
        </span>
        <div className="ml-auto flex gap-2">
          <button onClick={print} className="flex items-center gap-1 px-3 py-1.5 bg-rose-600 rounded-lg hover:bg-rose-700">
            {mode === 'office' ? <><Printer size={14} /> 印刷</> : <><FileText size={14} /> PDF（印刷画面）</>}
          </button>
          <button onClick={excel} disabled={busy} className="flex items-center gap-1 px-3 py-1.5 bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50"><FileSpreadsheet size={14} /> {busy ? '作成中…' : 'Excelでダウンロード'}</button>
          <button onClick={onClose} className="px-2 text-gray-300 hover:text-white"><X size={18} /></button>
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-gray-300 py-6">
        {mode === 'office' ? (
          <div className="bg-white mx-auto shadow" style={{ width: '210mm', minHeight: '297mm', padding: '15mm', color: '#333', fontFamily: "'Hiragino Kaku Gothic ProN','Meiryo',sans-serif" }}>
            <h1 style={{ fontSize: fs(15), fontWeight: 'bold', marginBottom: 4 }}>質問事項　{info.clientName}</h1>
            <div style={{ fontSize: fs(11), color: '#666', marginBottom: 16 }}>処理月：{info.processMonth}　／　質問日：{info.questionDate}　／　質問者：{info.questioner}　／　区分：{info.category}</div>
            <div style={{ fontSize: fs(11), fontWeight: 'bold', color: '#444', marginBottom: 10, paddingBottom: 4, borderBottom: '1px solid #eee' }}>確認事項</div>
            {list.map((it, i) => {
              const { list: placed, height } = placeImages(it.files)
              const others = (it.files || []).filter(f => f.kind !== 'image')
              return (
                <div key={i} style={{ marginBottom: 18 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <span style={{ fontSize: fs(15), lineHeight: 1.4 }}>{it.answered ? '☑' : '☐'}</span>
                    <span style={{ fontSize: fs(12), lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{it.text}</span>
                  </div>
                  {it.answer && <div style={{ marginLeft: 24, marginTop: 4, fontSize: fs(11), color: '#555', whiteSpace: 'pre-wrap' }}>→ {it.answer}</div>}
                  {placed.length > 0 && (
                    <div style={{ position: 'relative', margin: '6px 0 0 24px', height: `calc(${height}mm + 18px)`, width: `${AREA_W}mm`, outline: '1px dashed #e5e7eb' }}>
                      {placed.map(p => (
                        <div key={p.f.path} onPointerDown={e => startDrag(e, it, p.f.path)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
                          title="ドラッグで動かせます"
                          style={{ position: 'absolute', left: `${p.x}mm`, top: `${p.y}mm`, width: `${p.w}mm`, cursor: 'move', touchAction: 'none', zIndex: 1 }}>
                          {urls[p.f.path]
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={urls[p.f.path]} alt={p.f.name} draggable={false} style={{ width: '100%', display: 'block', border: '1px solid #ccc', userSelect: 'none' }} />
                            : <div style={{ height: `${p.h}mm`, background: '#f3f4f6' }} />}
                          <input type="range" min={MIN} max={MAX} value={p.f.mm || DEF_MM} title={`${p.f.mm || DEF_MM}mm`}
                            onChange={e => setMm(p.f.path, Number(e.target.value))} className="w-full" style={{ height: 14, position: 'absolute', left: 0, bottom: -16 }} />
                        </div>
                      ))}
                    </div>
                  )}
                  {others.length > 0 && <div style={{ marginLeft: 24, fontSize: fs(10), color: '#666' }}>添付：{others.map(f => f.name).join('、')}</div>}
                  <div style={{ marginTop: 8, marginLeft: 24, height: fs(24) }} />
                </div>
              )
            })}
          </div>
        ) : (
          <div className="bg-white mx-auto shadow" style={{ width: '210mm', minHeight: '297mm', padding: '15mm', fontFamily: '"ＭＳ Ｐゴシック","MS PGothic","Yu Gothic",sans-serif', fontSize: '10.5pt', color: '#000' }}>
            <div style={{ textAlign: 'right' }}>{today}</div>
            <div style={{ fontSize: '13pt', fontWeight: 'bold', marginTop: '2mm' }}>{info.clientName}　御中</div>
            <div style={{ textAlign: 'right', lineHeight: 1.5, marginTop: '2mm' }}>{OFFICE.name}{sender && <><br />担当：{sender}</>}<br /><span style={{ fontSize: '9pt' }}>TEL {OFFICE.tel}　FAX {OFFICE.fax}</span></div>
            <h1 style={{ textAlign: 'center', fontSize: '16pt', margin: '8mm 0 6mm', fontWeight: 'bold' }}>ご確認のお願い</h1>
            <p style={{ margin: '0 0 3mm', lineHeight: 1.6 }}>いつもお世話になっております。{info.processMonth ? `${info.processMonth}分の` : ''}処理にあたり、下記の点についてご確認をお願いいたします。</p>
            <p style={{ margin: '0 0 3mm', lineHeight: 1.6 }}>「ご回答」の欄にご記入のうえ、ご返送くださいますようお願いいたします。</p>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '4mm' }}>
              <thead><tr>{['No.', 'ご確認いただきたい内容', 'ご回答'].map(h => <th key={h} style={{ border: '1px solid #808080', background: '#E7E6E6', padding: '2mm' }}>{h}</th>)}</tr></thead>
              <tbody>
                {list.map((it, i) => {
                  const imgs = imgsOf(it)
                  const others = (it.files || []).filter(f => f.kind !== 'image')
                  return (
                    <tr key={i}>
                      <td style={{ border: '1px solid #808080', padding: '2mm', width: '11mm', textAlign: 'center' }}>{i + 1}</td>
                      <td style={{ border: '1px solid #808080', padding: '2mm', width: paths.length ? 'auto' : '52%', verticalAlign: 'top' }}>
                        <div style={{ display: 'flex', gap: '2mm', alignItems: 'flex-start' }}>
                          <div style={{ flex: '1 1 30mm', minWidth: '30mm', whiteSpace: 'pre-wrap', lineHeight: 1.5, wordBreak: 'break-all' }}>
                            {it.text}
                            {others.length > 0 && <div style={{ fontSize: '8.5pt', color: '#555', marginTop: '1mm' }}>添付：{others.map(f => f.name).join('、')}</div>}
                          </div>
                          {imgs.length > 0 && (
                            <div style={{ display: 'flex', flex: '0 1 auto', flexWrap: 'wrap', gap: '1.5mm', justifyContent: 'flex-end', alignItems: 'flex-start' }}>
                              {imgs.map(f => (
                                <div key={f.path} style={{ width: `${f.mm || DEF_MM}mm` }}>
                                  {urls[f.path]
                                    // eslint-disable-next-line @next/next/no-img-element
                                    ? <img src={urls[f.path]} alt={f.name} style={{ width: '100%', display: 'block', border: '1px solid #ccc' }} />
                                    : <div style={{ height: '20mm', background: '#f3f4f6' }} />}
                                  <input type="range" min={MIN} max={MAX} value={f.mm || DEF_MM} title={`${f.mm || DEF_MM}mm`}
                                    onChange={e => setMm(f.path, Number(e.target.value))} className="w-full" style={{ height: '14px' }} />
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ border: '1px solid #808080', padding: '2mm', height: '26mm', width: paths.length ? '30%' : undefined }}></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div style={{ fontSize: '9.5pt', marginTop: '4mm' }}>ご不明な点がございましたら、お気軽にお問い合わせください。</div>
          </div>
        )}
      </div>
    </div>
  )
}
