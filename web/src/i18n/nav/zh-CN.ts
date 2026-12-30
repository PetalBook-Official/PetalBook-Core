// The words of the bar at the bottom of a phone and of its page "Me".
export const navZhCN = {
  label: '主导航',
  readOnly: '你在此空间中仅有阅读权限。',
  noSpace: '请先创建空间。',
  needAccount: '通知功能需要账号。',
  notInView: '查看他人期间不显示通知。',
  create: {
    label: '新建内容',
    page: '页面',
    pageIn: (where: string) => `新建于「${where}」`,
    noteIn: (inbox: string) => `存入「${inbox}」`,
  },
  places: '快捷入口',
  appearance: '外观',
  moreLinks: '更多链接',
  allLinks: (n: number) => `查看全部 ${n} 个链接`,
}
