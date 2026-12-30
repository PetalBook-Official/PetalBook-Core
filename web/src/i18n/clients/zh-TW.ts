// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 客户端的名称、请求编号，以及登录设备列表（docs/api.md，「Client information」）。

export const clientsZhTW = {
  app: (system: string) => `PetalBook for ${system}`,
  desktopApp: 'PetalBook 桌面版',
  browser: '網頁端',
  otherBrowser: '其他網頁端',
  unknown: '未知用戶端',
  allApps: '全部應用程式',
  allBrowsers: '全部網頁端',
  request: {
    number: (n: string) => `要求編號 ${n}`,
    copy: '複製詳細資料',
    copied: '詳細資料已複製',
    copyFailed: '無法複製，請記下要求編號。',
    // 复制出去的每一行。
    fields: { number: '要求編號', time: '時間', client: '用戶端', build: '介面版本', error: '錯誤' },
  },
  devices: {
    title: '已登入的裝置',
    help: '這裡列出正在使用你帳號登入的應用程式和網頁端。每項儲存：平台和系統、應用程式版本或網頁端名稱、介面版本、用戶端的自我描述（User-Agent）、登入方式、登入時間和最近使用時間。',
    current: '目前裝置',
    unknown: '未知裝置',
    signedIn: '登入於',
    lastUsed: '最近使用',
    end: '登出',
    endFor: (name: string) => `讓「${name}」登出`,
    endTitle: (name: string) => `讓「${name}」登出？`,
    endHelp: '這台裝置需要重新登入才能繼續使用。',
    endThisHelp: '這是你正在使用的裝置，你將立即登出。',
    endOthers: '登出其他所有裝置',
    endOthersTitle: '登出其他所有裝置？',
    endOthersHelp: (n: number) => `其他 ${n} 台裝置需要重新登入，目前裝置保持登入。`,
    ended: '該裝置已登出',
    endedOthers: (n: number) => `已讓 ${n} 台裝置登出`,
    failed: '無法讀取已登入的裝置',
    endFailed: '無法讓該裝置登出',
    viewAll: (n: number) => `檢視全部 ${n} 個`,
    search: '搜尋裝置',
    noMatch: '沒有符合條件的裝置。',
  },
}
