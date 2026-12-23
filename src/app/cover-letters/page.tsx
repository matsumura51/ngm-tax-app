'use client'

import { useState } from 'react'
import CoverLetterMaker from '@/components/CoverLetterMaker'
import CoverLetterLogs from '@/components/CoverLetterLogs'
import CoverLetterPartners from '@/components/CoverLetterPartners'
import { useSessionState } from '@/lib/useSessionState'
import type { CoverLog } from '@/lib/coverLetter'

type Tab = '作成' | '送付ログ' | '取引先台帳'

export default function CoverLettersPage() {
  const [tabRaw, setTab] = useSessionState('coverLetters_tab', '作成')
  const tab = tabRaw as Tab
  const [reloadKey, setReloadKey] = useState(0)
  const [makerKey, setMakerKey] = useState(0)
  const [editLog, setEditLog] = useState<CoverLog | null>(null)   // 送付ログの「編集して送付」
  const editFromLog = (l: CoverLog) => { setEditLog(l); setMakerKey(k => k + 1); setTab('作成'); window.scrollTo({ top: 0 }) }
  return (
    <div className="p-6 max-w-6xl">
      <h1 className="text-2xl font-bold text-gray-800 mb-4">送付状</h1>
      <div className="flex border-b border-gray-200 mb-4">
        {(['作成', '送付ログ', '取引先台帳'] as Tab[]).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-5 py-2.5 text-sm font-medium border-b-2 -mb-px ${tab === t ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>{t}</button>
        ))}
      </div>
      {tab === '作成' && <CoverLetterMaker key={makerKey} fromLog={editLog} onLogged={() => setReloadKey(k => k + 1)} />}
      {tab === '送付ログ' && <CoverLetterLogs reloadKey={reloadKey} onEdit={editFromLog} />}
      {tab === '取引先台帳' && <CoverLetterPartners onChanged={() => { setEditLog(null); setMakerKey(k => k + 1) }} />}
    </div>
  )
}
