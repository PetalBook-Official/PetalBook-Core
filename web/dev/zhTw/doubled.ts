// Finds what a word that is missing in words.txt leaves behind: 全屏幕 with only 全屏 = 全螢幕 in the list becomes
// 全螢幕幕, and 连接已断开 becomes 連線已中斷連線.

// Doublings that are right. Each is Taiwan's word meeting the one beside it.
const RIGHT = ['預設設定', '使用使用者', '分欄欄位', '重新新增', '確認認證']

const twice = (text: string) => [
  ...text.matchAll(/(?=(\p{Script=Han}{1,4})\1)/gu),
  // The same word again with only an ending or 中斷 between.
  ...text.matchAll(/(?=(\p{Script=Han}{2,4})(?:已|了|中斷){1,3}\1)/gu),
]

/** The words that stand twice in `taiwan` where `simplified`, which it was made from, says none twice. */
export function doubled(simplified: string, taiwan: string): string[] {
  const text = RIGHT.reduce((t, word) => t.replaceAll(word, '|'), taiwan)
  const found = twice(text).map((m) => m[1]!)
  return found.length > twice(simplified).length ? found : []
}
