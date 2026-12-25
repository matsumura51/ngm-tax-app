// 年末調整の進捗（手で選ぶ）。
// 年末調整完了＝年末調整の計算・発送（申告）まで済み、全て完了＝法定調書・償却資産など1月末までの業務まで済み
export const YE_STATUSES = ['未完了', '年末調整完了', '全て完了'] as const
export type YeStatus = typeof YE_STATUSES[number]

// 保存されている値を3区分に読み替える（以前の「完了」は「年末調整完了」）
export function yeStatus(s: string | null | undefined): YeStatus {
  if (s === '完了') return '年末調整完了'
  return (YE_STATUSES as readonly string[]).includes(s || '') ? (s as YeStatus) : '未完了'
}

export const YE_STATUS_COLOR: Record<YeStatus, string> = {
  '未完了': 'text-orange-600 border-orange-300 bg-orange-50',
  '年末調整完了': 'text-blue-700 border-blue-300 bg-blue-50',
  '全て完了': 'text-green-700 border-green-300 bg-green-50',
}
