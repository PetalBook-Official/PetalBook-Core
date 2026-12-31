// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 举报与内容规则的中文文案（类型见 ../moderationTypes.ts）。

export const moderationZhTW = {
  // 举报对象的类型。
  kinds: {
    public_page: '公開頁面',
    publisher: '發布者',
    page: '頁面',
    space: '空間',
    person: '使用者',
  },
  // 举报的类别。
  categories: {
    spam: '垃圾訊息、詐騙或惡意軟體',
    harassment: '騷擾、霸凌或威脅',
    hate: '針對特定群體的仇恨內容',
    sexual: '色情內容',
    child_safety: '涉及未成年人的性內容',
    violence: '暴力或自我傷害',
    privacy: '外洩隱私或冒充他人',
    copyright: '未經許可使用',
    other: '其他問題或違法內容',
  },
  // 内容规则（/rules），所有服务器相同。
  rules: {
    // 句中作为链接时的写法。
    name: '內容規則',
    title: '內容規則',
    intro: '請勿發布或共用：',
    items: [
      '涉及未成年人的性內容',
      '色情內容',
      '威脅、騷擾或霸凌',
      '因身分而針對他人的仇恨內容',
      '宣揚暴力或自我傷害，或提供其方法',
      '他人的隱私資訊',
      '垃圾訊息、詐騙或惡意軟體',
      '你無權使用的內容',
      '其他違反法律的內容',
    ],
    outro: '違反規則的內容可能被下架，違反規則的帳號可能被停用。如發現問題，請使用頁面或使用者處的「檢舉」。',
    back: '返回應用程式',
    signIn: '返回登入',
  },
  contact: {
    label: '聯絡方式',
    line: '聯絡方式：',
  },
  // 发送举报的对话框。
  report: {
    page: '檢舉頁面…',
    space: '檢舉空間…',
    person: '檢舉…',
    publicPage: '檢舉此頁面',
    publisher: '檢舉發布者',
    title: {
      public_page: '檢舉此公開頁面',
      publisher: '檢舉發布者',
      page: '檢舉此頁面',
      space: '檢舉此空間',
      person: '檢舉此使用者',
    },
    category: '原因',
    choose: '請選擇原因',
    text: '說明',
    textOptional: '說明（選填）',
    textHelp: '如果問題出在附件、封面或版本記錄，請說明在哪裡檢視。',
    counter: (n: number, max: number) => `${n} / ${max}`,
    toSite: '改為傳送給網站管理員，而非組織管理員',
    childSafety: '此檢舉將傳送給網站管理員。',
    seen: '處理檢舉的人員可以看到你的姓名，被檢舉的人看不到。',
    copy: '檢舉內容的副本會隨檢舉一併傳送。',
    send: '傳送檢舉',
    cancel: '取消',
    sentTitle: '檢舉已傳送',
    reviewedTitle: '此前已處理',
    sentOrganization: (hours: number) => `檢舉已傳送給你所在組織的管理員，預計在 ${hours} 小時內處理。`,
    sentSite: (hours: number) => `檢舉已傳送給網站管理員，預計在 ${hours} 小時內處理。`,
    reviewed: '你此前檢舉過此內容，處理結果為不採取措施。本次檢舉已計數，未新增記錄。',
    done: '完成',
    errors: {
      limit: '已達到一天內的檢舉次數上限。請稍後再試。',
      gone: '此內容已無法檢舉。',
      failed: '無法傳送檢舉。請重試。',
      category: '請選擇原因。',
      text: '請描述問題。',
      tooLong: (max: number) => `最多 ${max} 個字元。`,
    },
  },
  // /report：公开页面页脚中的链接。
  reportPage: {
    title: '檢舉公開頁面',
    page: (url: string) => `頁面：${url}`,
    signedIn: '請選擇要檢舉的對象。公開頁面的副本會隨檢舉一併傳送。',
    signedOut: '要傳送檢舉，請登入，或透過聯絡方式聯絡管理員。',
    signedOutNoContact: '要傳送檢舉，請登入。',
    signIn: '登入',
    noPage: '請開啟公開頁面，並選擇頁面底部的「檢舉」。',
    back: '返回應用程式',
  },
  // 通知中心里的句子。
  notice: {
    received: {
      title: (site: boolean, n: number) => (site ? `${n} 則發給網站管理員的新檢舉` : `${n} 則發給你所在組織的新檢舉`),
    },
    closed: {
      title: (title: string) => `你對「${title}」的檢舉已處理`,
      acted: '已採取措施。',
      none: '未發現違反內容規則的情況。',
    },
    // 对当事人或空间所有者的通知。
    acted: {
      title: (title: string) => `管理員對「${title}」採取了措施`,
      actions: {
        warn: '警告',
        unpublish_space: '已下架該空間的公開頁面',
        disable_space: '已停用該空間',
        suspend_member: '已暫停你在該組織的成員身分',
        clear_profile: '已清除你的大頭貼、姓名和使用者名稱',
        disable_account: '已停用你的帳號',
      },
      join: '；',
      body: (actions: string, category: string) => `${actions}。原因：${category}。`,
      username: (name: string) => `你的新使用者名稱為 ${name}，請使用它或你的電子郵件登入。`,
      contact: (contact: string) => `如有異議，請聯絡 ${contact}。`,
      feedback: '如有異議，請透過「意見回饋」提出。',
    },
    overturned: { title: (title: string) => `關於「${title}」的處理決定已撤銷` },
  },
}
