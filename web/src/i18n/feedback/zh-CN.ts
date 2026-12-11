// “发送反馈”对话框（docs/api.md，“Feedback”）：发给谁、类型、内容、当前页面、两个勾选项（诊断信息——发送前完整显示；截图）和服务器可能的答复。

export const feedbackZhCN = {
  menu: '发送反馈',
  title: '发送反馈',
  description: '告诉我们一个问题、一个想法或一个疑问。内容只保存在这台服务器上，由运营它的人阅读。',
  to: {
    label: '发给谁',
    organisation: (name: string) => (name ? `你的组织（${name}）` : '你的组织'),
    site: '服务器的管理员',
  },
  kind: {
    label: '类型',
    problem: '问题',
    idea: '想法',
    question: '疑问',
  },
  text: {
    label: '内容',
    placeholder: '发生了什么，或者你希望怎样？',
    counter: (n: number, max: number) => `${n} / ${max}`,
    tooLong: (max: number) => `最多 ${max} 个字符。`,
  },
  page: {
    label: '你所在的页面（会随反馈一起发送）',
  },
  diagnostics: {
    label: '附上诊断信息',
    help: '有助于我们重现问题。下面就是将要发送的全部内容：',
    version: '应用版本',
    userAgent: '浏览器',
    screen: '屏幕尺寸',
    language: '语言',
    unknown: '未知',
  },
  screenshot: {
    label: '附上截图',
    choose: '选择图片',
    help: '最大 2 MB 的 PNG 或 JPEG。只随这条反馈保存。',
    remove: '移除截图',
    preview: '你附上的截图',
    wrongType: '只能附上 PNG 或 JPEG 图片。',
    tooBig: '图片超过了 2 MB。',
  },
  publicLink: '公开的想法与投票',
  send: '发送',
  sending: '正在发送…',
  cancel: '取消',
  sent: '谢谢，反馈已发送。',
  errors: {
    limit: '你今天发送的反馈已达上限，请明天再试。',
    uploads: '等待中的截图太多了，请一小时后再试。',
    off: '这里已关闭反馈功能。',
    invalid: '服务器没有接受这条反馈，请检查后再试。',
    imageType: '只能附上 PNG 或 JPEG 图片。',
    network: '无法连接服务器，请再试一次。',
    failed: '无法发送反馈。',
  },
}
