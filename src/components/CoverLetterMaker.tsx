'use client'

import { useEffect, useState } from 'react'
import { Download, Plus, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/fetchAllRows'
import {
  COVER_KINDS, FAX_CHECKS, CoverData, CoverItem, CoverKind, CoverPartner,
  buildCoverDocx, downloadBlob, recipientWithHonorific, safeFileName,
} from '@/lib/coverLetter'
import { sendHonorific, sendRecipientLines, splitAddressLine, splitRecipient, splitTrailingHonorific } from '@/lib/sendLines'

const ic = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
const lc = 'block text-xs font-medium text-gray-500 mb-1'

export type CoverClient = {
  id: string; code: string; name: string; entity_type: string | null
  send_postal_code: string | null; send_address: string | null; send_tel: string | null; send_recipient: string | null
  send_recipient2?: string | null; send_honorific?: string | null; send_address2?: string | null
  postal_code: string | null; address: string | null; phone: string | null; fax: string | null
}
export const COVER_CLIENT_COLS = 'id, code, name, entity_type, send_postal_code, send_address, send_address2, send_tel, send_recipient, send_recipient2, send_honorific, postal_code, address, phone, fax'

const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10)
const WINDOW_POS_KEY = 'coverLetter_windowPos'
const HONORIFICS = ['御中', '様', '']

// 顧客カルテの送付先（宛先1・2行目・敬称、住所1・2行目）から。送付先が空なら連絡先の住所・顧客名
function fromClient(c: CoverClient): Partial<CoverData> {
  const useSend = !!(c.send_address || c.send_postal_code)
  let lines = sendRecipientLines(c), honorific = sendHonorific(c)
  // 2行に分ける前の書き方（「〇〇株式会社　代表取締役〇〇様」が1つの欄）にも対応
  if (!c.send_recipient2 && c.send_recipient?.trim()) {
    const [r, h] = splitTrailingHonorific(c.send_recipient)
    const [r1, r2] = splitRecipient(r)
    lines = [r1, r2].filter(Boolean)
    if (h && !c.send_honorific) honorific = h
  }
  const [a1, a2] = useSend
    ? (c.send_address2 ? [c.send_address || '', c.send_address2] : splitAddressLine(c.send_address))
    : splitAddressLine(c.address)
  return {
    recipient: lines.join('\n'), honorific,
    postalCode: (useSend ? c.send_postal_code : c.postal_code) || '',
    address1: a1, address2: a2,
    telNo: (useSend && c.send_tel) || c.phone || '',
    faxNo: c.fax || '',
  }
}

function fromPartner(p: CoverPartner): Partial<CoverData> {
  return {
    recipient: p.name, honorific: p.honorific ?? '御中',
    postalCode: p.postal_code || '', address1: p.address1 || '', address2: p.address2 || '',
    telNo: p.tel || '', faxNo: p.fax || '',
  }
}

type Dest = 'client' | 'partner' | 'manual'

// 送付状の作成（顧客カルテのタブでは fixedClient を渡す）
export default function CoverLetterMaker({ fixedClient, onLogged }: { fixedClient?: CoverClient; onLogged?: () => void }) {
  const [userName, setUserName] = useState('')
  const [clients, setClients] = useState<CoverClient[]>([])
  const [partners, setPartners] = useState<CoverPartner[]>([])
  const [dest, setDest] = useState<Dest>('client')
  const [clientId, setClientId] = useState<string | null>(fixedClient?.id ?? null)
  const [clientQuery, setClientQuery] = useState('')
  const [partnerId, setPartnerId] = useState<string | null>(null)
  const [partnerQuery, setPartnerQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [d, setD] = useState<CoverData>({
    kind: 'normal', date: todayJst(), recipient: '', honorific: '御中', postalCode: '', address1: '', address2: '',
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

  async function loadPartners() {
    const supabase = createClient()
    const rows = await fetchAllRows<CoverPartner>(() => supabase.from('cover_letter_partners').select('*').order('name').order('id'))
    setPartners(rows)
  }

  function pickClient(c: CoverClient) {
    setClientId(c.id); setClientQuery('')
    setD(x => ({ ...x, ...fromClient(c) }))
  }
  function pickPartner(p: CoverPartner) {
    setPartnerId(p.id); setPartnerQuery('')
    setD(x => ({ ...x, ...fromPartner(p) }))
  }
  function changeDest(v: Dest) {
    setDest(v); setClientId(fixedClient?.id ?? null); setPartnerId(null)
    if (v === 'manual') setD(x => ({ ...x, recipient: '', honorific: '御中', postalCode: '', address1: '', address2: '', telNo: '', faxNo: '' }))
  }

  const selectedClient = fixedClient || clients.find(c => c.id === clientId) || null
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

  async function download() {
    if (!d.recipient.trim()) { alert('宛先を入力してください'); return }
    setBusy(true)
    try {
      const blob = await buildCoverDocx(d)
      const kindName = d.kind === 'fax' ? 'FAX送付状' : '送付状'
      downloadBlob(blob, `${kindName}_${safeFileName(d.recipient)}_${d.date.replace(/-/g, '')}.docx`)
      // ログを残す
      const supabase = createClient()
      const client = dest === 'client' || fixedClient ? selectedClient : null
      const { error } = await supabase.from('cover_letter_logs').insert({
        kind: d.kind,
        sent_date: d.date || todayJst(),
        client_id: client?.id ?? null,
        client_code: client?.code ?? null,
        partner_id: !fixedClient && dest === 'partner' ? partnerId : null,
        recipient: recipientWithHonorific(d),
        items: d.items.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), qty: i.qty.trim() })),
        subject: d.subject.trim() || null,
        note: d.note.trim() || null,
        sender: d.sender.trim() || null,
        updated_by: userName || null,
      })
      if (error) alert('Wordはダウンロードしましたが、ログの保存に失敗しました: ' + error.message)
      else onLogged?.()
    } catch (e) {
      alert('作成エラー: ' + (e instanceof Error ? e.message : String(e)))
    }
    setBusy(false)
  }

  const isFax = d.kind === 'fax'

  return (
    <div className="bg-white rounded-xl shadow p-5 space-y-4 text-sm">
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
        <div className="col-span-4">
          <label className={lc}>宛先 <span className="text-red-500">*</span></label>
          <textarea className={ic + ' resize-none leading-snug'} rows={2} value={d.recipient} onChange={e => set('recipient', e.target.value)} placeholder={'株式会社〇〇\n代表取締役〇〇'} />
          <div className="text-[11px] text-gray-400 mt-0.5">Enterで改行すると2行になります。敬称は最後の行に付きます</div>
        </div>
        <div>
          <label className={lc}>敬称</label>
          <select className={ic} value={d.honorific} onChange={e => set('honorific', e.target.value)}>
            {HONORIFICS.map(h => <option key={h} value={h}>{h || '（なし）'}</option>)}
          </select>
        </div>
        <div>
          <label className={lc}>日付</label>
          <input type="date" className={ic} value={d.date} onChange={e => set('date', e.target.value)} />
        </div>
      </div>

      {d.kind === 'window' && (
        <div className="grid grid-cols-6 gap-3">
          <div>
            <label className={lc}>郵便番号</label>
            <input className={ic} value={d.postalCode} onChange={e => set('postalCode', e.target.value)} placeholder="000-0000" />
          </div>
          <div className="col-span-5">
            <label className={lc}>住所（1行目）</label>
            <input className={ic} value={d.address1} onChange={e => set('address1', e.target.value)} />
          </div>
          <div className="col-span-6">
            <label className={lc}>住所（2行目：ビル名など）</label>
            <input className={ic} value={d.address2} onChange={e => set('address2', e.target.value)} />
          </div>
        </div>
      )}

      {isFax && (
        <div className="grid grid-cols-6 gap-3">
          <div className="col-span-2">
            <label className={lc}>FAX番号</label>
            <input className={ic} value={d.faxNo} onChange={e => set('faxNo', e.target.value)} />
          </div>
          <div className="col-span-2">
            <label className={lc}>電話番号</label>
            <input className={ic} value={d.telNo} onChange={e => set('telNo', e.target.value)} />
          </div>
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
        <label className={lc}>{isFax ? '連絡事項（書類の下に入ります）' : '備考（書類の下に入ります）'}</label>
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

      <div className="flex justify-end pt-2 border-t">
        <button type="button" onClick={download} disabled={busy}
          className="flex items-center gap-2 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50">
          <Download size={16} /> {busy ? '作成中...' : 'Wordでダウンロード'}
        </button>
      </div>
    </div>
  )
}
