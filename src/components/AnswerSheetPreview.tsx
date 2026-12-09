'use client'

// 顧問先回答用のプレビュー：添付画像を質問の横に入れた形で見て、画像の大きさを変えてから PDF・Excel に出す
import { useEffect, useMemo, useState } from 'react'
import { X, FileText, FileSpreadsheet } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { QItem, BUCKET, signedUrls } from '@/lib/questionFiles'
import { openAnswerSheetPrint, imgsOf, DEF_MM, QExcelInfo } from '@/lib/questionExcel'
import { OFFICE } from '@/lib/coverLetter'

type Props = {
  info: QExcelInfo
  items: QItem[]
  sender: string
  setItems: React.Dispatch<React.SetStateAction<QItem[]>>
  onClose: () => void
}

const MIN = 20, MAX = 120

export default function AnswerSheetPreview({ info, items, sender, setItems, onClose }: Props) {
  const list = useMemo(() => items.filter(it => !it.answered && it.text.trim()), [items])
  const paths = useMemo(() => list.flatMap(it => imgsOf(it).map(f => f.path)), [list])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(DEF_MM)

  useEffect(() => { if (paths.length) signedUrls(paths).then(setUrls) }, [paths.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps

  const setMm = (path: string | null, mm: number) =>
    setItems(prev => prev.map(it => it.files?.length
      ? { ...it, files: it.files.map(f => f.kind === 'image' && (path === null || f.path === path) ? { ...f, mm } : f) }
      : it))

  function pdf() { openAnswerSheetPrint(info, list, sender, urls) }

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
      await m.downloadQuestionAnswerSheet(info, list, sender, images)
    } catch (e) {
      alert('Excelの作成に失敗しました: ' + (e instanceof Error ? e.message : String(e)))
    }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex flex-col">
      <div className="bg-gray-800 text-white px-4 py-2 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-bold">顧問先回答用のプレビュー</span>
        {paths.length > 0 && (
          <label className="flex items-center gap-2">
            すべての画像の大きさ
            <input type="range" min={MIN} max={MAX} value={all} onChange={e => { const v = Number(e.target.value); setAll(v); setMm(null, v) }} />
            <span className="w-12">{all}mm</span>
          </label>
        )}
        <span className="text-gray-300 text-xs">画像ごとの大きさは、画像の下のつまみで変えられます（保存すると覚えます）</span>
        <div className="ml-auto flex gap-2">
          <button onClick={pdf} className="flex items-center gap-1 px-3 py-1.5 bg-rose-600 rounded-lg hover:bg-rose-700"><FileText size={14} /> PDF（印刷画面）</button>
          <button onClick={excel} disabled={busy} className="flex items-center gap-1 px-3 py-1.5 bg-green-600 rounded-lg hover:bg-green-700 disabled:opacity-50"><FileSpreadsheet size={14} /> {busy ? '作成中…' : 'Excelでダウンロード'}</button>
          <button onClick={onClose} className="px-2 text-gray-300 hover:text-white"><X size={18} /></button>
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-gray-300 py-6">
        <div className="bg-white mx-auto shadow" style={{ width: '210mm', minHeight: '297mm', padding: '15mm', fontFamily: '"ＭＳ Ｐゴシック","MS PGothic","Yu Gothic",sans-serif', fontSize: '10.5pt', color: '#000' }}>
          <div style={{ textAlign: 'right' }}>{new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date())}</div>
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
      </div>
    </div>
  )
}
