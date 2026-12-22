// 「我的导出」页，以及对话框里「在后台准备」的文字。

export const myExportsZhCN = {
  title: '我的导出',
  description: (days: number | undefined) =>
    `来自所有空间、在后台生成的导出。${days === undefined ? '到期后删除。' : `保留 ${days} 天，然后删除。`}`,
  accountKept: (size: string) => `其中包含你的账号数据副本（${size}）。`,
  accountKeptLink: '在「个人资料」中管理',
  list: '导出列表',
  loadFailed: '无法加载你的导出',
  empty: '暂无导出。',
  limits: (kept: number, maxKept: number, used: string, maxBytes: string) =>
    `已保留 ${kept} / ${maxKept} 个 · 已用 ${used} / ${maxBytes}`,
  limitsLabel: '保留的导出',
  state: {
    queued: '排队中',
    running: '生成中',
    ready: '已就绪',
    failed: '失败',
    expired: '已过期',
  } as Record<string, string>,
  format: { md: 'Markdown 文件（zip）', site: 'HTML 网站（zip）', account: 'JSON 文件（zip）' } as Record<
    string,
    string
  >,
  wholeSpace: '整个空间',
  folder: (path: string) => `文件夹：${path}`,
  spaceGone: '你无法再打开此空间',
  expires: (days: number) => (days <= 0 ? '今天到期' : days === 1 ? '明天到期' : `${days} 天后到期`),
  expiredOn: (when: string) => `已于 ${when} 过期`,
  reason: (text: string) => `原因：${text}`,
  warnings: (n: number) => `有 ${n} 项未能包含`,
  download: '下载',
  downloadHint: '如果下载没有开始，请再次点击「下载」。',
  delete: '删除',
  cancel: '取消导出',
  deleteTitle: '删除此导出？',
  deleteBody: '文件将被删除，且无法恢复。如有需要，可以重新导出。',
  cancelTitle: '取消此导出？',
  cancelBody: '导出将停止，不会保留任何文件。',
  keep: '保留',
  keepGoing: '继续生成',
  deleted: '导出已删除',
  canceled: '导出已取消',
  deleteFailed: '无法删除此导出',
  accountData: '我的账号数据',
  account: {
    title: '下载我的账号数据',
    copyTitle: '我的账号数据副本',
    copyHelp: '服务器上与你的账号相关的数据，将打包为 zip 并在后台生成。',
    readyNote: '如需重新申请，请先删除此副本。',
    open: '申请副本…',
    dialogTitle: '申请我的账号数据副本',
    confirm: '申请副本',
    help: '服务器上与你的账号相关的数据，将打包为一个 zip。该文件在后台生成，并保留一段时间。',
    includesTitle: '包含的内容',
    includes: [
      '你的个人资料、邮箱地址、语言，以及已关联的第三方登录账号（仅包含名称，不含令牌）',
      '通行密钥和 API 令牌的名称与日期（不含密钥和令牌的值）',
      '你所属的组织、组和空间，以及你在其中的角色',
      '你的通知',
      '你最近 90 天的登录和安全记录',
    ],
    notIncluded: '空间中的内容不包含在内。请在各空间的设置中分别导出；压缩包会列出你拥有的空间，并附上各自的链接。',
    limits: '每 24 小时可申请一次。申请前需要再次验证身份。',
    notIncludedDisabled: '空间中的内容不包含在内；压缩包会列出你拥有的空间。',
    limitsDisabled: '每 24 小时可申请一次。',
    startedDisabled: '你的账号数据正在生成，生成完成后，文件将显示在此页面上。',
    button: '生成我的账号数据',
    starting: '正在申请…',
    started: '你的账号数据正在生成，完成后将通知你。',
    status: '你的上一次申请',
    ready: (size: string, days: number) =>
      `${size}。${days <= 0 ? '今天到期' : days === 1 ? '明天到期' : `${days} 天后到期`}。`,
    failed: '可以重新申请。',
    expired: '可以重新申请。',
    download: '下载',
    loadFailed: '无法加载你上一次申请的状态',
    askFailed: '无法申请你的账号数据',
    again: (minutes: number) => {
      const h = Math.floor(minutes / 60)
      const m = minutes % 60
      return `可在 ${[h > 0 ? `${h} 小时` : '', m > 0 ? `${m} 分钟` : ''].filter(Boolean).join(' ')}后再次申请。`
    },
  },
  job: {
    button: '在后台生成',
    keep: '取消',
    starting: '正在开始…',
    intro: (files: number, size: string) => `此导出较大（${files} 个文件，约 ${size}），无法直接下载。`,
    where: (days: number | undefined) =>
      `文件将在服务器后台生成，完成后通知你，并列在「导入与导出」页的「我的导出」中，${
        days === undefined ? '到期后删除，到期日显示在该处。' : `保留 ${days} 天，然后删除。`
      }`,
    introPage: (files: number) => `内容过多（${files} 个文件），无法直接下载。`,
    started: '导出正在后台生成，完成后将通知你。',
    open: '打开「我的导出」',
    manage: '在「我的导出」中管理',
  },
}
