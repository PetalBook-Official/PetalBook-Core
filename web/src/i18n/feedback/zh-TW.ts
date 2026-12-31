// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 「发送反馈」对话框（docs/api.md，「Feedback」）：发给谁、类型、内容、当前页面、两个勾选项（诊断信息——发送前完整显示；截图）和服务器可能的答复。

export const feedbackZhTW = {
  menu: '傳送意見回饋…',
  title: '傳送意見回饋',
  description: '提交一個問題、想法或疑問。內容僅儲存在這台伺服器上，由其營運者閱讀。',
  to: {
    label: '發給誰',
    organization: (name: string) => (name ? `你的組織（${name}）` : '你的組織'),
    site: '伺服器的管理員',
  },
  kind: {
    label: '類型',
    problem: '問題',
    idea: '想法',
    question: '疑問',
  },
  text: {
    label: '內容',
    placeholder: '發生了什麼，或者你希望怎樣？',
    counter: (n: number, max: number) => `${n} / ${max}`,
    tooLong: (max: number) => `最多 ${max} 個字元。`,
  },
  page: {
    label: '你所在的頁面（會隨意見回饋一起傳送）',
  },
  diagnostics: {
    label: '附上診斷資訊',
    help: '有助於重現問題。以下是將要傳送的全部內容：',
    userAgent: '用戶端',
    build: '介面版本',
    screen: '螢幕尺寸',
    language: '語言',
    unknown: '未知',
  },
  screenshot: {
    label: '附上螢幕擷取畫面',
    choose: '選擇圖片',
    help: '最大 2 MB 的 PNG 或 JPEG。只隨這則意見回饋儲存。',
    remove: '移除螢幕擷取畫面',
    preview: '你附上的螢幕擷取畫面',
    wrongType: '只能附上 PNG 或 JPEG 圖片。',
    tooBig: '圖片超過了 2 MB。',
  },
  publicLink: '公開的想法與投票',
  send: '傳送',
  sending: '正在傳送…',
  cancel: '取消',
  sent: '意見回饋已傳送。',
  errors: {
    limit: '你今天傳送的意見回饋已達上限，請明天再試。',
    uploads: '等待處理的螢幕擷取畫面過多，請一小時後再試。',
    off: '意見回饋功能已關閉。',
    invalid: '伺服器未接受這則意見回饋，請檢查後重試。',
    imageType: '只能附上 PNG 或 JPEG 圖片。',
    network: '無法連線至伺服器，請重試。',
    failed: '無法傳送意見回饋。',
  },
}
