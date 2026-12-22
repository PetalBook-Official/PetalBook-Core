// 举报与内容规则的中文文案（类型见 ../moderationTypes.ts）。

export const moderationZhCN = {
  // 举报对象的类型。
  kinds: {
    public_page: '公开页面',
    publisher: '发布者',
    page: '页面',
    space: '空间',
    person: '用户',
  },
  // 举报的类别。
  categories: {
    spam: '垃圾信息、欺诈或恶意软件',
    harassment: '骚扰、欺凌或威胁',
    hate: '针对特定群体的仇恨内容',
    sexual: '色情内容',
    child_safety: '涉及未成年人的性内容',
    violence: '暴力或自我伤害',
    privacy: '泄露隐私或冒充他人',
    copyright: '未经许可使用',
    other: '其他问题或违法内容',
  },
  // 内容规则（/rules），所有服务器相同。
  rules: {
    // 句中作为链接时的写法。
    name: '内容规则',
    title: '内容规则',
    intro: '请勿发布或共享：',
    items: [
      '涉及未成年人的性内容',
      '色情内容',
      '威胁、骚扰或欺凌',
      '因身份而针对他人的仇恨内容',
      '宣扬暴力或自我伤害，或提供其方法',
      '他人的隐私信息',
      '垃圾信息、欺诈或恶意软件',
      '你无权使用的内容',
      '其他违反法律的内容',
    ],
    outro: '违反规则的内容可能被下线，违反规则的账号可能被停用。如发现问题，请使用页面或用户处的「举报」。',
    back: '返回应用',
    signIn: '返回登录',
  },
  contact: {
    label: '联系方式',
    line: '联系方式：',
  },
  // 发送举报的对话框。
  report: {
    page: '举报页面…',
    space: '举报空间…',
    person: '举报…',
    publicPage: '举报此页面…',
    publisher: '举报发布者…',
    title: {
      public_page: '举报此公开页面',
      publisher: '举报发布者',
      page: '举报此页面',
      space: '举报此空间',
      person: '举报此用户',
    },
    category: '原因',
    choose: '请选择原因',
    text: '说明',
    textOptional: '说明（选填）',
    textHelp: '如果问题出在附件、封面或历史版本，请说明在哪里查看。',
    counter: (n: number, max: number) => `${n} / ${max}`,
    toSite: '改为发送给站点管理员，而非组织管理员',
    childSafety: '此举报将发送给站点管理员。',
    seen: '处理举报的人员可以看到你的姓名，被举报的人看不到。',
    copy: '举报内容的副本会随举报一并发送。',
    send: '发送举报',
    cancel: '取消',
    sentTitle: '举报已发送',
    reviewedTitle: '此前已处理',
    sentOrganization: (hours: number) => `举报已发送给你所在组织的管理员，预计在 ${hours} 小时内处理。`,
    sentSite: (hours: number) => `举报已发送给站点管理员，预计在 ${hours} 小时内处理。`,
    reviewed: '你此前举报过此内容，处理结果为不采取措施。本次举报已计数，未新建记录。',
    done: '完成',
    errors: {
      limit: '已达到一天内的举报次数上限。请稍后再试。',
      gone: '此内容已无法举报。',
      failed: '无法发送举报。请重试。',
      category: '请选择原因。',
      text: '请描述问题。',
      tooLong: (max: number) => `最多 ${max} 个字符。`,
    },
  },
  // /report：公开页面页脚中的链接。
  reportPage: {
    title: '举报公开页面',
    page: (url: string) => `页面：${url}`,
    signedIn: '请选择要举报的对象。公开页面的副本会随举报一并发送。',
    signedOut: '要发送举报，请登录，或通过联系方式联系管理员。',
    signedOutNoContact: '要发送举报，请登录。',
    signIn: '登录',
    noPage: '请打开公开页面，并选择页面底部的「举报」。',
    back: '返回应用',
  },
  // 通知中心里的句子。
  notice: {
    received: {
      title: (site: boolean, n: number) => (site ? `${n} 条发给站点管理员的新举报` : `${n} 条发给你所在组织的新举报`),
    },
    closed: {
      title: (title: string) => `你对「${title}」的举报已处理`,
      acted: '已采取措施。',
      none: '未发现违反内容规则的情况。',
    },
    // 对当事人或空间所有者的通知。
    acted: {
      title: (title: string) => `管理员对「${title}」采取了措施`,
      actions: {
        warn: '警告',
        unpublish_space: '已下线该空间的公开页面',
        disable_space: '已停用该空间',
        suspend_member: '已暂停你在该组织的成员身份',
        clear_profile: '已清除你的头像、姓名和用户名',
        disable_account: '已停用你的账号',
      },
      join: '；',
      body: (actions: string, category: string) => `${actions}。原因：${category}。`,
      username: (name: string) => `你的新用户名为 ${name}，请使用它或你的邮箱登录。`,
      contact: (contact: string) => `如有异议，请联系 ${contact}。`,
      feedback: '如有异议，请通过「反馈」提出。',
    },
    overturned: { title: (title: string) => `关于「${title}」的处理决定已撤销` },
  },
}
