// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 分享对话框中的链接发送与「发送副本」。

export const sendOutZhTW = {
  ways: '分享方式',
  linkPart: '分享連結',
  copyPart: '傳送副本',
  copyNote: '副本為目前內容，不包含之後的變更。',
  sendLink: '傳送連結',
  printView: '開啟列印檢視畫面',
  noExport: '你所在的組織不允許匯出此空間的內容。',
  noExportViewing: '以他人身分檢視時不能匯出。',
  choices: '傳送內容',
  text: '文字',
  textHint: '標題和內文，不含格式。',
  pdfHint: '版式與列印一致',
  savedOnly: 'Markdown 和 HTML 為上次儲存的內容。',
  attachments: '附件',
  all: '全選',
  picked: (n: number) => `已選 ${n} 個`,
  otherFiles: (n: number) => `顯示其他檔案（${n}）`,
  others: '其他檔案',
  attachmentsHint: (n: number) => `頁面中的 ${n} 個附件`,
  reach: {
    members: '僅有存取權限的人可以開啟。',
    anyone: '持有連結的任何人都可以開啟。',
  },
  tooLong: '此頁面過長，無法以文字傳送。請選擇 Markdown 或 PDF。',
  search: '搜尋附件',
  tooMany: (n: number) => `一次最多可以分享 ${n} 個檔案。`,
  back: '返回',
  send: '傳送',
  preparing: '正在準備檔案…',
  failed: '無法傳送',
  filesFailed: '無法傳送檔案',
  why: {
    offline: '目前沒有連線。',
    gone: '有檔案已不存在。',
    too_large: (max: string) => `檔案合計不能超過 ${max}。`,
    disk_full: '此裝置的儲存空間不足。',
  },
} as const
