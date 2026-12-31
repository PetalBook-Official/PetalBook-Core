// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

export const guideZhTW = {
  // The shared stepper (components/guide/Guide.tsx).
  stepOf: (n: number, total: number) => `第 ${n} 步，共 ${total} 步`,
  steps: '步驟',
  back: '上一步',
  next: '下一步',
  done: '完成',
  edit: '回到這一步',
  advanced: '進階：直接填寫',
  useGuide: '使用設定精靈',
  copy: '複製',
  copyOf: (what: string) => `複製「${what}」`,
  copied: '已複製',
  copyFailed: '複製失敗，請選取後手動複製。',
  newTab: '（在新分頁開啟）',
  newTabInApp: '（在 App 外開啟）',
  test: '測試連線',
  testing: '正在測試…',
  testOk: '連線正常。',
  testFailed: '連線失敗。',
  outside: '這一步在 PetalBook 之外完成',
  inside: '這一步在這裡完成',
}
