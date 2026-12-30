// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 「我的导出」页，以及对话框里「在后台准备」的文字。

export const myExportsZhTW = {
  title: '我的匯出',
  description: '來自所有空間、在後台產生的匯出。到期後刪除。',
  accountKept: (size: string) => `其中包含你的帳號資料副本（${size}）。`,
  accountActive: '你的帳號資料副本也在產生中，並計入可同時產生的匯出數量。',
  accountKeptLink: '在「個人資料」中管理',
  list: '匯出清單',
  loadFailed: '無法載入你的匯出',
  empty: '暫無匯出。',
  limits: (kept: number, maxKept: number, used: string, maxBytes: string) =>
    `已保留 ${kept} / ${maxKept} 個 · 已用 ${used} / ${maxBytes}`,
  limitsLabel: '保留的匯出',
  state: {
    queued: '排隊中',
    running: '產生中',
    ready: '已就緒',
    failed: '失敗',
    expired: '已過期',
  } as Record<string, string>,
  format: { md: 'Markdown 檔案（zip）', site: 'HTML 網站（zip）', account: 'JSON 檔案（zip）' } as Record<
    string,
    string
  >,
  wholeSpace: '整個空間',
  folder: (path: string) => `資料夾：${path}`,
  spaceGone: '你無法再開啟此空間',
  expires: (days: number) => (days <= 0 ? '今天到期' : days === 1 ? '明天到期' : `${days} 天後到期`),
  expiredOn: (when: string) => `已於 ${when} 過期`,
  reason: (text: string) => `原因：${text}`,
  // 导出失败的原因，按服务器给出的代码（docs/api.md，“Why an export failed or lacks something”）。
  errors: {
    exports_full: '匯出檔案已佔滿可用空間。請先刪除一些匯出，或稍後重試。',
    no_pages: '該位置沒有可匯出的頁面。',
    not_found: '該空間或資料夾已不存在。',
    export_forbidden: '你已無權匯出此空間。',
    space_disabled: '該空間已停用。',
    canceled: '匯出已取消。',
    interrupted: '伺服器在匯出完成前停止執行。請重新匯出。',
    failed: '伺服器未能產生此匯出。請稍後重試。',
  } as Record<string, string>,
  // 未能包含某个附件的原因。
  lacks: {
    unreadable: '無法讀取該檔案。',
    bucket: '附件儲存貯體未能提供該檔案。',
    repository: '附件儲存庫未能提供該檔案。',
    name: '該檔案的名稱無法用於壓縮檔。',
    recycled_bucket: '該檔案存放在附件儲存貯體中；匯出資源回收筒中的空間時不會讀取儲存貯體。',
    recycled_repository:
      '附件存放在附件儲存庫中；匯出資源回收筒中的空間時不會讀取附件儲存庫。儲存庫網址見 REMOTE.txt。',
    bucket_list: '無法讀取附件儲存貯體中的檔案清單。',
    repository_list: '附件儲存庫未能完整讀取，可能還有未在此列出的附件缺少。請稍後重新匯出。',
    no_files: '該空間被刪除時，其檔案已不在伺服器上，因此沒有可匯出的檔案。',
  } as Record<string, string>,
  lackLine: (of: string[], reason: string) => [...of, reason].join('：'),
  lackMore: (n: number) => `另有 ${n} 項，完整清單見壓縮檔中的 NOT-INCLUDED.txt。`,
  missing: (n: number) => `有 ${n} 個附件未能包含在內`,
  warnings: '部分內容未能包含在內',
  missingList: '壓縮檔中的 NOT-INCLUDED.txt 欄出了全部未包含的附件。',
  download: '下載',
  downloadHint: '如果下載沒有開始，請再次點選「下載」。',
  delete: '刪除',
  cancel: '取消匯出',
  deleteTitle: '刪除此匯出？',
  deleteBody: '檔案將被刪除，且無法復原。如有需要，可以重新匯出。',
  cancelTitle: '取消此匯出？',
  cancelBody: '匯出將停止，不會保留任何檔案。',
  keep: '保留',
  keepGoing: '繼續產生',
  deleted: '匯出已刪除',
  canceled: '匯出已取消',
  deleteFailed: '無法刪除此匯出',
  accountData: '我的帳號資料',
  account: {
    title: '下載我的帳號資料',
    copyTitle: '我的帳號資料副本',
    copyHelp: '伺服器上與你的帳號相關的資料，將打包為 zip 並在後台產生。',
    readyNote: '如需重新申請，請先刪除此副本。',
    open: '申請副本',
    dialogTitle: '申請我的帳號資料副本',
    confirm: '申請副本',
    help: '伺服器上與你的帳號相關的資料，將打包為一個 zip。該檔案在後台產生，並保留一段時間。',
    includesTitle: '包含的內容',
    includes: [
      '你的個人資料、電子郵件地址、語言，以及已關聯的第三方登入帳號（僅包含名稱，不含權杖）',
      '通行密鑰和 API 權杖的名稱與日期（不含金鑰和權杖的值）',
      '你所屬的組織、群組和空間，以及你在其中的角色',
      '你的通知',
      '你最近 90 天的登入和安全記錄',
    ],
    notIncluded: '空間中的內容不包含在內。請在各空間的設定中分別匯出；壓縮檔會列出你擁有的空間，並附上各自的連結。',
    limits: '每 24 小時可申請一次。申請前需要再次驗證身分。',
    notIncludedDisabled: '空間中的內容不包含在內；壓縮檔會列出你擁有的空間。',
    limitsDisabled: '每 24 小時可申請一次。',
    startedDisabled: '你的帳號資料正在產生，產生完成後，檔案將顯示在此頁面上。',
    button: '產生我的帳號資料',
    starting: '正在申請…',
    started: '你的帳號資料正在產生，完成後將通知你。',
    status: '你的上一次申請',
    ready: (size: string, days: number) =>
      `${size}。${days <= 0 ? '今天到期' : days === 1 ? '明天到期' : `${days} 天後到期`}。`,
    failed: '可以重新申請。',
    expired: '可以重新申請。',
    download: '下載',
    loadFailed: '無法載入你上一次申請的狀態',
    askFailed: '無法申請你的帳號資料',
    again: (minutes: number) => {
      const h = Math.floor(minutes / 60)
      const m = minutes % 60
      return `可在 ${[h > 0 ? `${h} 小時` : '', m > 0 ? `${m} 分鐘` : ''].filter(Boolean).join(' ')}後再次申請。`
    },
  },
  job: {
    button: '在後台產生',
    keep: '取消',
    starting: '正在開始…',
    intro: (files: number, size: string) => `此匯出較大（${files} 個檔案，約 ${size}），無法直接下載。`,
    where: (days: number | undefined) =>
      `檔案將在伺服器後台產生，完成後通知你，並列在「匯入與匯出」頁的「我的匯出」中，${
        days === undefined ? '到期後刪除，到期日顯示在該處。' : `保留 ${days} 天，然後刪除。`
      }`,
    introPage: (files: number) => `內容過多（${files} 個檔案），無法直接下載。`,
    started: '匯出正在後台產生，完成後將通知你。',
    open: '開啟「我的匯出」',
    manage: '在「我的匯出」中管理',
  },
}
