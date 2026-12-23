'use client'

import { useEffect, useState } from 'react'
import { Download, Eye, FileText, Plus, Trash2, X } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/fetchAllRows'
import {
  COVER_KINDS, FAX_CHECKS, NOTE_LABELS, noteLabelOf, CoverData, CoverItem, CoverKind, CoverLog, CoverPartner,
  buildCoverDocx, downloadBlob, recipientWithHonorific, safeFileName,
} from '@/lib/coverLetter'
import { coverHtml, openCoverPrint, windowLines } from '@/lib/coverPrint'
import { charLen, clientAddress, clientRecipient } from '@/lib/sendLines'
import EnvelopeView from '@/components/EnvelopeView'

const ic = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const lc = 'block text-xs font-medium text-gray-500 mb-1'

export type CoverClient = {
  id: string; code: string; name: string; entity_type: string | null
  send_postal_code: string | null; send_address: string | null; send_tel: string | null; send_recipient: string | null
  send_recipient2?: string | null; send_honorific?: string | null; send_address2?: string | null
  send_recipient3?: string | null; send_address3?: string | null
  postal_code: string | null; address: string | null; phone: string | null; fax: string | null
}
export const COVER_CLIENT_COLS = 'id, code, name, entity_type, send_postal_code, send_address, send_address2, send_address3, send_tel, send_recipient, send_recipient2, send_recipient3, send_honorific, postal_code, address, phone, fax'

const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10)
const WINDOW_POS_KEY = 'coverLetter_windowPos'
const HONORIFICS = ['御中', '様', '']

// 顧客カルテの送付先（宛先・住所それぞれ3行まで・敬称）から。送付先が空なら連絡先の住所・顧客名
function fromClient(c: CoverClient): Partial<CoverData> {
  const r = clientRecipient(c), a = clientAddress(c)
  const useSend = !!(c.send_address || c.send_postal_code)
  return {
    recipient: r.lines.join('\n'), honorific: r.honorific,
    postalCode: a.postal,
    address1: a.lines[0] || '', address2: a.lines[1] || '', address3: a.lines.slice(2).join('　'),
    telNo: (useSend && c.send_tel) || c.phone || '',
    faxNo: c.fax || '',
  }
}

function fromPartner(p: CoverPartner): Partial<CoverData> {
  return {
    recipient: p.name, honorific: p.honorific ?? '御中',
    postalCode: p.postal_code || '', address1: p.address1 || '', address2: p.address2 || '', address3: '',
    telNo: p.tel || '', faxNo: p.fax || '',
  }
}

// 送付ログの宛先（敬称込みの1行）を宛先と敬称に分ける
function splitRecipient(s: string): { recipient: string; honorific: string } {
  const m = s.match(/^([\s\S]*?)[\s　]+(御中|様)$/)
  return m ? { recipient: m[1], honorific: m[2] } : { recipient: s, honorific: '' }
}

type Dest = 'client' | 'partner' | 'manual'

// 複数社作成の1社分（宛先・住所・FAX番号などは会社ごと。ほかは共通）
type Target = { client: CoverClient; data: Partial<CoverData> }

// 送付状の作成（顧客カルテのタブでは fixedClient を渡す）
// fromLog：送付ログの「編集して送付」で、そのときの内容を入れて始める
export default function CoverLetterMaker({ fixedClient, onLogged, fromLog }: { fixedClient?: CoverClient; onLogged?: () => void; fromLog?: CoverLog | null }) {
  const [userName, setUserName] = useState('')
  const [clients, setClients] = useState<CoverClient[]>([])
  const [partners, setPartners] = useState<CoverPartner[]>([])
  const [dest, setDest] = useState<Dest>('client')
  const [clientId, setClientId] = useState<string | null>(fixedClient?.id ?? null)
  const [clientQuery, setClientQuery] = useState('')
  const [partnerId, setPartnerId] = useState<string | null>(null)
  const [partnerQuery, setPartnerQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [multi, setMulti] = useState(false)
  const [targets, setTargets] = useState<Target[]>([])
  const [preview, setPreview] = useState<number | null>(null)   // プレビューで見ている会社（何番目か）
  const [pvMode, setPvMode] = useState<'page' | 'window'>('page')  // プレビュー：全体／窓の位置
  const [logClient, setLogClient] = useState<CoverClient | null>(null)  // 送付ログから入れた顧問先（契約終了などで一覧に無いとき用）
  const [d, setD] = useState<CoverData>({
    kind: 'normal', date: todayJst(), recipient: '', honorific: '御中', postalCode: '', address1: '', address2: '', address3: '',
    faxNo: '', telNo: '', sender: '', subject: '', pages: '', checks: ['ご確認ください'], items: [{ name: '', qty: '1' }],
    note: '', windowTop: 20, windowLeft: 25,
  })
  const set = <K extends keyof CoverData>(k: K, v: CoverData[K]) => setD(x => ({ ...x, [k]: v }))

  useEffect(() => {
    const supabase = createClient()
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data } = await supabase.from('users').select('name').eq('id', user.id).maybeSingle()
        const name = (data?.name || '').trim()
        setUserName(name)
        setD(x => ({ ...x, sender: x.sender || name }))
      }
    })()
    try {
      const v = JSON.parse(localStorage.getItem(WINDOW_POS_KEY) || 'null')
      if (v && typeof v.top === 'number' && typeof v.left === 'number') setD(x => ({ ...x, windowTop: v.top, windowLeft: v.left }))
    } catch { /* 既定のまま */ }
    if (fixedClient) {
      setD(x => ({ ...x, ...fromClient(fixedClient) }))
    } else {
      fetchAllRows<CoverClient>(() => supabase.from('clients').select(COVER_CLIENT_COLS).is('contract_end_date', null).order('code')).then(setClients)
    }
    loadPartners()
  }, [fixedClient])

  // 送付ログから「編集して送付」：そのときの内容を入れる（日付は今日・差出人は今の人・宛名の位置はこのパソコンの設定）
  useEffect(() => {
    if (!fromLog) return
    const l = fromLog
    const supabase = createClient()
    ;(async () => {
      let base: Partial<CoverData> = {}
      if (l.client_id) {
        const { data: c } = await supabase.from('clients').select(COVER_CLIENT_COLS).eq('id', l.client_id).maybeSingle()
        if (c) { base = fromClient(c as CoverClient); setLogClient(c as CoverClient) }
        if (!fixedClient) { setDest('client'); setMulti(false); setClientId(l.client_id) }
      } else if (l.partner_id && !fixedClient) {
        const { data: p } = await supabase.from('cover_letter_partners').select('*').eq('id', l.partner_id).maybeSingle()
        if (p) base = fromPartner(p as CoverPartner)
        setDest('partner'); setPartnerId(l.partner_id)
      } else if (!fixedClient) setDest('manual')
      const saved: Partial<CoverData> = { ...(l.data || {}) }
      delete saved.windowTop; delete saved.windowLeft; delete saved.date; delete saved.sender
      // 宛先：作ったときの内容があればそれ。無ければ（古いログ）カルテ等と同じならその行分け、違えばログの宛先
      const rec = saved.recipient !== undefined ? { recipient: saved.recipient, honorific: saved.honorific ?? '' }
        : base.recipient !== undefined && recipientWithHonorific({ recipient: base.recipient, honorific: base.honorific ?? '' }) === l.recipient
          ? { recipient: base.recipient, honorific: base.honorific ?? '' }
          : splitRecipient(l.recipient)
      setD(x => ({
        ...x, ...base, ...saved, ...rec,
        kind: l.kind, date: todayJst(), sender: x.sender,
        items: l.items?.length ? l.items.map(i => ({ name: i.name, qty: i.qty })) : [{ name: '', qty: '1' }],
        subject: saved.subject ?? l.subject ?? '', note: saved.note ?? l.note ?? '',
      }))
    })()
  }, [fromLog, fixedClient])

  async function loadPartners() {
    const supabase = createClient()
    const rows = await fetchAllRows<CoverPartner>(() => supabase.from('cover_letter_partners').select('*').order('name').order('id'))
    setPartners(rows)
  }

  function pickClient(c: CoverClient) {
    setClientQuery('')
    if (multiOn) {
      setTargets(t => t.some(x => x.client.id === c.id) ? t : [...t, { client: c, data: fromClient(c) }])
      return
    }
    setClientId(c.id)
    setD(x => ({ ...x, ...fromClient(c) }))
  }
  function setTarget(i: number, k: keyof CoverData, v: string) {
    setTargets(t => t.map((x, j) => j === i ? { ...x, data: { ...x.data, [k]: v } } : x))
  }
  function toggleMulti(on: boolean) {
    setMulti(on); setTargets([]); setClientId(null); setClientQuery('')
  }
  function pickPartner(p: CoverPartner) {
    setPartnerId(p.id); setPartnerQuery('')
    setD(x => ({ ...x, ...fromPartner(p) }))
  }
  function changeDest(v: Dest) {
    setDest(v); setClientId(fixedClient?.id ?? null); setPartnerId(null)
    if (v === 'manual') setD(x => ({ ...x, recipient: '', honorific: '御中', postalCode: '', address1: '', address2: '', address3: '', telNo: '', faxNo: '' }))
  }

  const multiOn = multi && !fixedClient && dest === 'client'
  const selectedClient = fixedClient || clients.find(c => c.id === clientId) || (logClient && logClient.id === clientId ? logClient : null)
  const selectedPartner = partners.find(p => p.id === partnerId) || null
  const norm = (s: string) => s.normalize('NFKC').toLowerCase()
  const clientMatches = clientQuery.trim()
    ? clients.filter(c => norm(c.name).includes(norm(clientQuery)) || c.code.includes(clientQuery.trim())).slice(0, 10) : []
  const partnerMatches = partnerQuery.trim()
    ? partners.filter(p => norm(p.name).includes(norm(partnerQuery)) || norm(p.address1 || '').includes(norm(partnerQuery))).slice(0, 10) : []

  function setItem(i: number, k: keyof CoverItem, v: string) {
    setD(x => ({ ...x, items: x.items.map((it, j) => j === i ? { ...it, [k]: v } : it) }))
  }
  function setWindowPos(k: 'windowTop' | 'windowLeft', v: number) {
    setD(x => {
      const next = { ...x, [k]: v }
      try { localStorage.setItem(WINDOW_POS_KEY, JSON.stringify({ top: next.windowTop, left: next.windowLeft })) } catch { /* 無視 */ }
      return next
    })
  }

  // 作る送付状（複数社なら会社ごと。宛先・住所・FAX番号などは会社ごと、ほかは共通）
  const docs: CoverData[] = multiOn ? targets.map(t => ({ ...d, ...t.data })) : [d]
  const kindName = d.kind === 'fax' ? 'FAX送付状' : '送付状'
  const outName = () => multiOn
    ? `${kindName}_複数社${targets.length}件_${d.date.replace(/-/g, '')}`
    : `${kindName}_${safeFileName(d.recipient)}_${d.date.replace(/-/g, '')}`

  function check(): boolean {
    if (multiOn) {
      if (!targets.length) { alert('顧問先を選んでください'); return false }
      const empty = targets.filter(t => !(t.data.recipient || '').trim())
      if (empty.length) { alert('宛先が空の会社があります：\n・' + empty.map(t => t.client.name).join('\n・')); return false }
      return true
    }
    if (!d.recipient.trim()) { alert('宛先を入力してください'); return false }
    return true
  }

  // ログを残す（会社ごとに1件）
  async function writeLogs(what: string) {
    const supabase = createClient()
    const items = d.items.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), qty: i.qty.trim() }))
    const base = { kind: d.kind, sent_date: d.date || todayJst(), items, subject: d.subject.trim() || null, note: d.note.trim() || null, sender: d.sender.trim() || null, updated_by: userName || null }
    const client = dest === 'client' || fixedClient ? selectedClient : null
    const rows = multiOn
      ? targets.map(t => ({ ...base, client_id: t.client.id, client_code: t.client.code, partner_id: null, recipient: recipientWithHonorific({ recipient: t.data.recipient || '', honorific: t.data.honorific ?? '' }), data: { ...d, ...t.data } }))
      : [{ ...base, client_id: client?.id ?? null, client_code: client?.code ?? null, partner_id: !fixedClient && dest === 'partner' ? partnerId : null, recipient: recipientWithHonorific(d), data: d }]
    let { error } = await supabase.from('cover_letter_logs').insert(rows)
    // data の列がまだ無い（SQL未実行）ときは、作ったときの内容を残さずに保存する
    if (error && /data/.test(error.message)) {
      const plain = rows.map(({ data: _d, ...x }) => { void _d; return x })
      error = (await supabase.from('cover_letter_logs').insert(plain)).error
    }
    if (error) alert(`${what}は作りましたが、ログの保存に失敗しました: ` + error.message)
    else onLogged?.()
  }

  async function download() {
    if (!check()) return
    setBusy(true)
    try {
      const blob = await buildCoverDocx(docs)
      downloadBlob(blob, outName() + '.docx')
      await writeLogs('Word')
    } catch (e) {
      alert('作成エラー: ' + (e instanceof Error ? e.message : String(e)))
    }
    setBusy(false)
  }

  // PDF：印刷用の画面を開く（ポップアップが止められないよう、クリックの中ですぐ開く）
  function printPdf() {
    if (!check()) return
    if (openCoverPrint(docs, outName())) writeLogs('印刷用の画面')
  }

  const isFax = d.kind === 'fax'

  return (
    <div className="bg-white rounded-xl shadow p-5 space-y-4 text-sm">
      {fromLog && (
        <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
          送付ログ（{fromLog.sent_date}「{fromLog.recipient}」）の内容を入れました。日付は今日・差出人はあなたになっています。直してから出力すると、送付ログに新しく1件残ります（元のログはそのまま）。
          {!fromLog.data && <div className="mt-0.5 text-amber-700">※ 以前の送付状のため、住所・郵便番号・FAX番号は今のカルテ（取引先台帳）から入れています。</div>}
        </div>
      )}
      {/* 種類 */}
      <div>
        <label className={lc}>種類</label>
        <div className="flex flex-wrap gap-2">
          {COVER_KINDS.map(k => (
            <button key={k.value} type="button" onClick={() => set('kind', k.value as CoverKind)}
              className={`px-4 py-2 rounded-lg border text-sm ${d.kind === k.value ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}>
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {/* 送付先の選び方 */}
      {!fixedClient && (
        <div>
          <label className={lc}>送付先</label>
          <div className="flex flex-wrap gap-2 mb-2">
            {([['client', '顧問先から'], ['partner', '取引先台帳から'], ['manual', '手入力']] as [Dest, string][]).map(([v, l]) => (
              <button key={v} type="button" onClick={() => changeDest(v)}
                className={`px-3 py-1.5 rounded-lg border text-xs ${dest === v ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'}`}>{l}</button>
            ))}
          </div>
          {dest === 'client' && (
            <label className="flex items-center gap-1.5 mb-2 text-xs text-gray-700 cursor-pointer w-fit">
              <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={multi} onChange={e => toggleMulti(e.target.checked)} />
              複数社作成（顧問先を何社でも選べます。宛先・住所は会社ごと、書類・備考などは共通）
            </label>
          )}
          {multiOn && (
            <div className="space-y-2">
              <div className="relative">
                <input className={ic} placeholder="顧客名・コードで探して追加" value={clientQuery} onChange={e => setClientQuery(e.target.value)} />
                {clientMatches.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                    {clientMatches.map(c => {
                      const added = targets.some(t => t.client.id === c.id)
                      return (
                        <button key={c.id} type="button" disabled={added} onClick={() => pickClient(c)}
                          className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm disabled:text-gray-300 disabled:hover:bg-white">
                          <span className="font-mono text-xs text-gray-400 mr-2">{c.code}</span>{c.name}{added && '（追加済み）'}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              {targets.length === 0 ? (
                <p className="text-xs text-gray-400 px-1">まだ選んでいません</p>
              ) : (
                <div className="border border-gray-200 rounded-lg divide-y">
                  <div className="px-3 py-1.5 bg-gray-50 text-xs text-gray-600 font-medium rounded-t-lg">選んだ顧問先 {targets.length}社（宛先・住所はカルテの送付先から。ここで直すこともできます）</div>
                  {targets.map((t, i) => (
                    <div key={t.client.id} className="px-3 py-2 grid grid-cols-12 gap-2 items-start">
                      <div className="col-span-3 pt-1.5">
                        <span className="font-mono text-xs text-gray-400 mr-1">{t.client.code}</span>
                        <span className="text-sm font-medium">{t.client.name}</span>
                      </div>
                      <div className="col-span-4">
                        <textarea className={ic + ' resize-none leading-snug !py-1'} rows={Math.max(2, (t.data.recipient || '').split('\n').length)}
                          value={t.data.recipient || ''} onChange={e => setTarget(i, 'recipient', e.target.value)} placeholder="宛先（Enterで改行）" />
                      </div>
                      <div className="col-span-1">
                        <select className={ic + ' !px-1 !py-1'} value={t.data.honorific ?? ''} onChange={e => setTarget(i, 'honorific', e.target.value)}>
                          {HONORIFICS.map(h => <option key={h} value={h}>{h || 'なし'}</option>)}
                        </select>
                      </div>
                      <div className="col-span-3 space-y-1">
                        {d.kind === 'window' && (<>
                          <input className={ic + ' !py-1'} value={t.data.postalCode || ''} onChange={e => setTarget(i, 'postalCode', e.target.value)} placeholder="郵便番号" />
                          {(['address1', 'address2', 'address3'] as const).map((k, j) => (
                            <input key={k} className={ic + ' !py-1'} value={t.data[k] || ''} onChange={e => setTarget(i, k, e.target.value)} placeholder={`住所${j + 1}行目`} />
                          ))}
                        </>)}
                        {isFax && (<>
                          <input className={ic + ' !py-1'} value={t.data.faxNo || ''} onChange={e => setTarget(i, 'faxNo', e.target.value)} placeholder="FAX番号" />
                          <input className={ic + ' !py-1'} value={t.data.telNo || ''} onChange={e => setTarget(i, 'telNo', e.target.value)} placeholder="電話番号" />
                        </>)}
                        {d.kind === 'normal' && <span className="text-[11px] text-gray-400">（通常の送付状は宛先だけ使います）</span>}
                      </div>
                      <div className="col-span-1 flex justify-end gap-1 pt-1">
                        <button type="button" title="プレビュー" onClick={() => { setPvMode('page'); setPreview(i) }} className="text-gray-400 hover:text-blue-600"><Eye size={16} /></button>
                        <button type="button" title="外す" onClick={() => setTargets(x => x.filter((_, j) => j !== i))} className="text-gray-300 hover:text-red-500"><X size={16} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {dest === 'client' && !multiOn && (
            selectedClient ? (
              <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 rounded-lg">
                <span className="font-mono text-xs text-gray-500">{selectedClient.code}</span>
                <span className="font-medium">{selectedClient.name}</span>
                <button type="button" onClick={() => setClientId(null)} className="ml-auto text-xs text-gray-400 hover:text-gray-600">×</button>
              </div>
            ) : (
              <div className="relative">
                <input className={ic} placeholder="顧客名・コードで探す" value={clientQuery} onChange={e => setClientQuery(e.target.value)} />
                {clientMatches.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                    {clientMatches.map(c => (
                      <button key={c.id} type="button" onClick={() => pickClient(c)} className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm">
                        <span className="font-mono text-xs text-gray-400 mr-2">{c.code}</span>{c.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          )}
          {dest === 'partner' && (
            selectedPartner ? (
              <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 rounded-lg">
                <span className="font-medium">{selectedPartner.name}</span>
                <span className="text-xs text-gray-500">{selectedPartner.address1}</span>
                <button type="button" onClick={() => setPartnerId(null)} className="ml-auto text-xs text-gray-400 hover:text-gray-600">×</button>
              </div>
            ) : (
              <div className="relative">
                <input className={ic} placeholder={partners.length ? '取引先名・住所で探す' : '取引先台帳に登録がありません（「取引先台帳」で登録・Excel取り込み）'}
                  value={partnerQuery} onChange={e => setPartnerQuery(e.target.value)} />
                {partnerMatches.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                    {partnerMatches.map(p => (
                      <button key={p.id} type="button" onClick={() => pickPartner(p)} className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm">
                        {p.name}<span className="text-xs text-gray-400 ml-2">{p.address1}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* 宛先 */}
      <div className="grid grid-cols-6 gap-3">
        {!multiOn && (<>
          <div className="col-span-4">
            <label className={lc}>宛先 <span className="text-red-500">*</span></label>
            <textarea className={ic + ' resize-none leading-snug'} rows={3} value={d.recipient} onChange={e => set('recipient', e.target.value)} placeholder={'株式会社〇〇\n代表取締役〇〇'} />
            <div className="text-[11px] text-gray-400 mt-0.5">Enterで改行すると行が分かれます（3行まで）。敬称は最後の行に付きます</div>
          </div>
          <div>
            <label className={lc}>敬称</label>
            <select className={ic} value={d.honorific} onChange={e => set('honorific', e.target.value)}>
              {HONORIFICS.map(h => <option key={h} value={h}>{h || '（なし）'}</option>)}
            </select>
          </div>
        </>)}
        <div className={multiOn ? 'col-start-6' : ''}>
          <label className={lc}>日付</label>
          <input type="date" className={ic} value={d.date} onChange={e => set('date', e.target.value)} />
        </div>
      </div>

      {d.kind === 'window' && !multiOn && (
        <div className="grid grid-cols-6 gap-3">
          <div>
            <label className={lc}>郵便番号</label>
            <input className={ic} value={d.postalCode} onChange={e => set('postalCode', e.target.value)} placeholder="000-0000" />
          </div>
          <div className="col-span-5">
            <label className={lc}>住所（1行目）</label>
            <input className={ic} value={d.address1} onChange={e => set('address1', e.target.value)} />
          </div>
          <div className="col-span-3">
            <label className={lc}>住所（2行目：ビル名など）</label>
            <input className={ic} value={d.address2} onChange={e => set('address2', e.target.value)} />
          </div>
          <div className="col-span-3">
            <label className={lc}>住所（3行目）</label>
            <input className={ic} value={d.address3} onChange={e => set('address3', e.target.value)} />
          </div>
        </div>
      )}

      {isFax && (
        <div className="grid grid-cols-6 gap-3">
          {!multiOn && (<>
            <div className="col-span-2">
              <label className={lc}>FAX番号</label>
              <input className={ic} value={d.faxNo} onChange={e => set('faxNo', e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className={lc}>電話番号</label>
              <input className={ic} value={d.telNo} onChange={e => set('telNo', e.target.value)} />
            </div>
          </>)}
          <div className="col-span-2">
            <label className={lc}>送付枚数（本状を含む）</label>
            <input className={ic} inputMode="numeric" value={d.pages} onChange={e => set('pages', e.target.value)} placeholder="例: 3" />
          </div>
          <div className="col-span-6">
            <label className={lc}>件名</label>
            <input className={ic} value={d.subject} onChange={e => set('subject', e.target.value)} />
          </div>
          <div className="col-span-6 flex flex-wrap gap-4">
            {FAX_CHECKS.map(c => (
              <label key={c} className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={d.checks.includes(c)}
                  onChange={e => set('checks', e.target.checked ? [...d.checks, c] : d.checks.filter(x => x !== c))} />
                {c}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* 送る書類 */}
      <div>
        <label className={lc}>送る書類</label>
        <div className="space-y-2">
          {d.items.map((it, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input className={ic} value={it.name} onChange={e => setItem(i, 'name', e.target.value)} placeholder="例: 源泉徴収票（〇〇さん）" />
              <input className={ic + ' w-24 text-right'} value={it.qty} onChange={e => setItem(i, 'qty', e.target.value)} placeholder="部数" />
              <span className="text-xs text-gray-400 w-4">部</span>
              <button type="button" onClick={() => setD(x => ({ ...x, items: x.items.length > 1 ? x.items.filter((_, j) => j !== i) : [{ name: '', qty: '1' }] }))}
                className="text-gray-300 hover:text-red-500"><Trash2 size={15} /></button>
            </div>
          ))}
          <button type="button" onClick={() => setD(x => ({ ...x, items: [...x.items, { name: '', qty: '1' }] }))}
            className="flex items-center gap-1 text-xs text-blue-600 hover:underline"><Plus size={13} /> 行を足す</button>
        </div>
      </div>

      <div>
        <div className="flex items-center gap-2 mb-1">
          <select className="border border-gray-300 rounded px-1.5 py-0.5 text-xs text-gray-700" value={noteLabelOf(d)} onChange={e => set('noteLabel', e.target.value)}
            title="「以上」の下に、この見出しを付けて文章を入れます">
            {NOTE_LABELS.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
          <span className="text-xs text-gray-500">（「{isFax ? '以上よろしくお願い致します。' : '以上'}」の下に、この見出しを付けて入ります。空なら何も入りません）</span>
        </div>
        <textarea className={ic + ' h-20 resize-y'} value={d.note} onChange={e => set('note', e.target.value)} />
      </div>

      <div className="grid grid-cols-6 gap-3 items-end">
        <div className="col-span-2">
          <label className={lc}>差出人</label>
          <input className={ic} value={d.sender} onChange={e => set('sender', e.target.value)} />
        </div>
        {d.kind === 'window' && (
          <div className="col-span-4 text-xs text-gray-500">
            <div className="mb-1">宛名の位置（用紙の端から・長3封筒の窓に合わせる。このパソコンに覚えます）</div>
            <div className="flex items-center gap-2">
              上から <input type="number" className="border border-gray-300 rounded px-2 py-1 w-16 text-right" value={d.windowTop} onChange={e => setWindowPos('windowTop', Number(e.target.value) || 0)} /> mm
              <span className="ml-3">左から</span> <input type="number" className="border border-gray-300 rounded px-2 py-1 w-16 text-right" value={d.windowLeft} onChange={e => setWindowPos('windowLeft', Number(e.target.value) || 0)} /> mm
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap justify-end items-center gap-2 pt-2 border-t">
        {multiOn && targets.length > 0 && <span className="text-xs text-gray-500 mr-auto">{targets.length}社分を1つのファイルに1社1ページで作ります</span>}
        <button type="button" onClick={() => { setPvMode('page'); setPreview(0) }} disabled={multiOn && !targets.length}
          className="flex items-center gap-2 px-4 py-2.5 border border-blue-300 text-blue-700 hover:bg-blue-50 rounded-lg font-medium disabled:opacity-50">
          <Eye size={16} /> プレビュー
        </button>
        <button type="button" onClick={printPdf} disabled={busy}
          className="flex items-center gap-2 px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-medium disabled:opacity-50">
          <FileText size={16} /> PDFで出力（印刷画面）
        </button>
        <button type="button" onClick={download} disabled={busy}
          className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50">
          <Download size={16} /> {busy ? '作成中...' : 'Wordでダウンロード'}
        </button>
      </div>

      {/* プレビュー：出力する1枚の全体（PDFと同じ配置）。窓付き封筒は窓の位置も。複数社は前・次で切り替え */}
      {preview !== null && docs[preview] && (() => {
        const pd = docs[preview], w = windowLines(pd)
        const over = [...w.addr, ...w.rec].filter(l => charLen(l) > 19)
        const title = multiOn ? targets[preview]?.client.name : ''
        const mode = pd.kind === 'window' ? pvMode : 'page'
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
            <div className="bg-white rounded-xl shadow-xl p-4 max-w-full max-h-[94vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
                <h3 className="font-bold text-gray-800">プレビュー{title && <span className="ml-2 text-sm font-normal text-gray-600">{title}</span>}</h3>
                <div className="flex flex-wrap items-center gap-2">
                  {pd.kind === 'window' && (
                    <div className="flex rounded-lg border border-gray-300 overflow-hidden text-xs mr-2">
                      {([['page', '全体'], ['window', '窓の位置（長3封筒）']] as const).map(([v, l]) => (
                        <button key={v} type="button" onClick={() => setPvMode(v)}
                          className={`px-3 py-1 ${mode === v ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>{l}</button>
                      ))}
                    </div>
                  )}
                  {docs.length > 1 && (<>
                    <button type="button" disabled={preview === 0} onClick={() => setPreview(preview - 1)}
                      className="px-2 py-1 text-xs border rounded disabled:opacity-30">＜ 前の会社</button>
                    <span className="text-xs text-gray-600">{preview + 1}/{docs.length}</span>
                    <button type="button" disabled={preview === docs.length - 1} onClick={() => setPreview(preview + 1)}
                      className="px-2 py-1 text-xs border rounded disabled:opacity-30">次の会社 ＞</button>
                  </>)}
                  <button type="button" onClick={() => setPreview(null)} className="text-gray-400 hover:text-gray-700 ml-2"><X size={18} /></button>
                </div>
              </div>
              <div className="overflow-auto min-h-0 flex-1 bg-gray-200 rounded">
                {mode === 'page' ? (
                  <div style={{ zoom: 0.8 }}>
                    <iframe title="送付状のプレビュー" srcDoc={coverHtml([pd], '送付状', true)} className="block border-0" style={{ width: '820px', height: '1150px' }} />
                  </div>
                ) : (
                  <div className="bg-white p-3">
                    <EnvelopeView zip={w.zip} addr={w.addr} rec={w.rec} aSize={w.aSize} rSize={w.rSize} top={pd.windowTop} left={pd.windowLeft}
                      warnings={over.length ? [`19文字を超えている行があります：${over.join('／')}`] : []} />
                  </div>
                )}
              </div>
              <div className="flex flex-wrap justify-end items-center gap-2 pt-3">
                <span className="text-[11px] text-gray-400 mr-auto">PDFと同じ配置です（Wordは行の位置が少しずれることがあります）{docs.length > 1 ? `。出力は${docs.length}社分まとめてです` : ''}</span>
                <button type="button" onClick={printPdf} disabled={busy}
                  className="flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-medium disabled:opacity-50">
                  <FileText size={15} /> PDFで出力（印刷画面）
                </button>
                <button type="button" onClick={download} disabled={busy}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50">
                  <Download size={15} /> {busy ? '作成中...' : 'Wordでダウンロード'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
