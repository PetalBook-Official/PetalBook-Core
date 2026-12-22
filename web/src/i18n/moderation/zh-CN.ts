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
