// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 中转站（docs/api.md，“Drop area”）：自己的几台设备之间临时放东西的地方。

export const dropZhTW = {
  nav: '中轉站',
  shortcut: 'Alt+Shift+D',
  title: '中轉站',
  description:
    '在你自己的裝置之間臨時存放一段文字、一個連結或一個檔案，再在另一台裝置上取出。僅你本人可見，不會進入任何空間。',
  add: {
    label: '放進中轉站',
    placeholder: '在此輸入或貼上文字、連結；也可以直接貼上圖片，或把檔案拖入',
    button: '放入',
    files: '選擇檔案',
    cancel: (name: string) => `取消上傳 ${name}`,
    cancelTitle: '取消上傳',
    processing: '處理中…',
    sending: (name: string) => `正在上傳 ${name}…`,
    added: '已放入中轉站',
    dropHere: '放開滑鼠，將檔案放入中轉站',
    needText: '請先輸入內容。',
  },
  list: {
    label: '中轉站中的項目',
    empty: '中轉站為空。貼上文字或圖片，或拖入檔案，內容將同步到你的其他裝置。',
    more: '顯示更多',
    loading: '正在讀取…',
    failed: '無法讀取中轉站。',
    retry: '重試',
  },
  item: {
    text: '文字',
    link: '連結',
    file: '檔案',
    image: '圖片',
    showMore: '展開',
    showLess: '收合',
    copy: '複製',
    copied: '已複製',
    copyFailed: (keys: string) => `無法自動複製：文字已選取，請按 ${keys}。`,
    download: '下載',
    pin: '釘選',
    unpin: '取消釘選',
    pinned: '已釘選',
    toInbox: '移至收件匣',
    movedToInbox: '已移至收件匣',
    openPage: '開啟',
    delete: '刪除',
    deleteSure: '確定刪除？',
    deleted: '已刪除',
    openLink: '開啟連結',
    expires: (when: string) => `將於 ${when} 刪除`,
    keeps: '不會被自動刪除',
    size: (n: string) => n,
    when: (when: string) => when,
  },
  usage: {
    label: '已用空間',
    of: (used: string, max: string) => `${used} / ${max}`,
    count: (n: number, max: number) => `${n} / ${max} 項`,
  },
  expiry: {
    label: '自動刪除',
    hint: '到期的項目將被永久刪除，不經過資源回收筒；釘選的項目除外。已有的項目也依新的時間計算。',
    d1: '1 天後',
    d7: '7 天後',
    d30: '30 天後',
    never: '不自動刪除',
    saved: '已儲存',
    confirmTitle: '立即刪除這些項目？',
    confirmBody: (n: number, more: boolean) =>
      more && n === 0
        ? '縮短後，超過期限的項目將立即被永久刪除；清單尚未全部載入，可能有超過該期限的項目。'
        : more
          ? `縮短後，將立即永久刪除至少 ${n} 項；清單尚未全部載入，超過期限的項目可能更多。`
          : `縮短後，將立即永久刪除 ${n} 項。`,
    confirmAction: '刪除並修改',
    cancel: '取消',
  },
  stream: {
    offline: '無法即時同步，正在定期重新整理。',
  },
  tooLarge: (name: string, size: string, limit: string) => `「${name}」（${size}）超過單一檔案的上限 ${limit}。`,
}
