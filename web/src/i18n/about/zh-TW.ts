// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 设置中的「关于」。

export const aboutZhTW = {
  version: (v: string) => `版本 ${v}`,
  withBuild: (v: string, build: string) => `${v}（組建編號 ${build}）`,
  buildAside: (b: string) => `（${b}）`,
  testBuild: '測試版',
  developmentBuild: '開發版',
  app: '應用程式版本',
  appNote: '安裝在此裝置上的應用程式。',
  web: '介面版本',
  webNote: '目前顯示的頁面和控制項。',
  server: '伺服器版本',
  serverNote: '儲存空間內容的服務。',
  system: '系統',
  window: '視窗大小',
  unknownSystem: '其他',
  copy: '複製版本資訊',
  copyNote: '用於報告故障，僅包含版本、系統和視窗大小。',
  copied: '版本資訊已複製',
  copyFailed: '無法複製版本資訊。',
}
