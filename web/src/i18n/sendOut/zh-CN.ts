// 页面菜单中的「发送到其他应用」。

export const sendOutZhCN = {
  menu: '发送到其他应用…',
  // 只能发送文字时，直接打开系统面板。
  menuNow: '发送到其他应用',
  title: '发送到其他应用',
  choices: '发送内容',
  link: '链接',
  text: '文字',
  textHint: '标题和正文，不含格式。',
  attachments: '附件',
  attachmentsHint: (n: number) => `页面中的 ${n} 个附件`,
  reach: {
    members: '仅有访问权限的人可以打开。',
    organization: (org: string) => `${org} 中的所有人都可以打开。`,
    signedIn: '已登录且持有链接的人都可以打开。',
    anyone: '持有链接的任何人都可以打开。',
    unknown: '目前无法确认哪些人可以打开。',
  },
  manage: '管理访问权限',
  tooLong: '此页面过长，无法以文字发送。请改用导出。',
  search: '搜索附件',
  tooMany: (n: number) => `一次最多可以分享 ${n} 个文件。`,
  back: '返回',
  send: '发送',
  preparing: '正在准备文件…',
  failed: '无法发送',
  filesFailed: '无法发送文件',
  why: {
    offline: '当前没有连接。',
    gone: '有文件已不存在。',
    too_large: (max: string) => `文件合计不能超过 ${max}。`,
    disk_full: '此设备的存储空间不足。',
  },
} as const
