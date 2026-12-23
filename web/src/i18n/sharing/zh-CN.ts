import { withName } from '../spacing.ts'

export const sharingZhCN = {
  // The button and the dialog of a page or a space.
  share: '分享',
  shareTitle: (title: string) => `分享「${title}」`,
  copyLink: '复制链接',
  linkCopied: '已复制链接',
  copyFailed: '无法复制链接。请重试。',
  close: '关闭',
  loadFailed: '无法加载访问权限。',
  retry: '重试',

  // What everyone in the organization may do in a space: the control, in the dialog, the members and a new space.
  access: '组织访问权限',
  none: '仅空间成员',
  read: (org: string) => withName('', org, '的所有成员可以阅读'),
  edit: (org: string) => withName('', org, '的所有成员可以编辑'),
  canRead: '可以阅读',
  canEdit: '可以编辑',
  limitedBySite: '未生效：受站点管理员限制。',
  limitedByOrganization: '未生效：受组织管理员限制。',
  // A choice that cannot be picked, as the settings are.
  notAllowedBySite: '站点管理员不允许此选项。',
  notAllowedByOrganization: '组织管理员不允许此选项。',
  forced: '由管理员为所有空间统一设置。',
  // The layer's own note, after the line that names it.
  note: (text: string) => `说明：${text}`,
  readOnly: '你可以查看访问权限。管理此空间成员的人可以更改。',
  narrowOnly: '你不是此空间的成员，因此只能缩小访问范围。如需扩大，请先接管空间。',
  // The same, under a choice that would widen it.
  narrowOnlyShort: '需要先接管空间。',
  personalSpace: '个人空间只属于你，不能对组织开放。',
  noOrganization: '这个空间不属于任何组织，不能对组织开放。',

  // Before the access becomes wider (a second step of the dialog), and after a change.
  openTitle: (space: string, org: string) => `${withName('对', org, '开放')}「${space}」？`,
  openText: (org: string) =>
    withName('', org, '的所有成员可以阅读其中的全部页面、附件和历史版本，包括以后添加的页面。'),
  open: '开放',
  editTitle: (space: string, org: string) => `${withName('允许', org, '的所有成员编辑')}「${space}」？`,
  editText: (org: string) => withName('', org, '的所有成员可以阅读、更改、移动和删除其中的全部页面。'),
  allow: '允许',
  back: '返回',
  cancel: '取消',
  saved: '已更改组织访问权限',
  closed: '空间已改为仅成员可以访问',
  saveFailed: '无法更改组织访问权限',

  // The line about the space in the dialog; `n` is null where the members are not all counted (groups).
  members: (page: boolean, n: number | null) =>
    `${n === null ? '这个空间的成员' : `这个空间的 ${n} 名成员`}可以打开此${page ? '页面' : '空间'}。`,
  manageMembers: '管理成员',
  link: '链接',
  // Over the pages of a space the person is no member of.
  notMember: '你不是此空间的成员。',

  // "All spaces": the tabs, and the list of the spaces that are open.
  mine: '我的空间',
  openTab: '对组织开放',
  searchOpen: '搜索对组织开放的空间',
  openLoadFailed: '无法加载对组织开放的空间。',
  showMore: '显示更多',
  noneOpen: (org: string) => withName('尚无对', org, '所有成员开放的空间。'),
  noMatch: '没有匹配的空间。',
  listed: '已在我的空间中',
  add: '添加到我的空间',
  addNamed: (space: string) => `将「${space}」添加到我的空间`,
  remove: '从我的空间移除',
  removeNamed: (space: string) => `将「${space}」从我的空间移除`,
  added: (space: string) => `已将「${space}」添加到我的空间`,
  removed: (space: string) => `已将「${space}」从我的空间移除`,
  addFailed: '无法添加到我的空间',
  removeFailed: '无法从我的空间移除',
  openTo: (org: string) => withName('对', org, '开放'),

  // The console: the card of the three settings, and the questions before one of them opens something.
  card: '分享',
  cardNote: '空间可对组织开放的范围，以及新空间的默认设置。',
  forceTitle: (org: string) => withName('开放', org, '的所有空间？'),
  forceTitleSite: '开放所有组织的所有空间？',
  forceText: '现有空间也会开放，包括成员很少的空间。个人空间不受影响。',
  force: '全部开放',
  loosenTitle: '放宽此限制？',
  loosenText: '之前选择、目前未生效的共享将重新生效。',
  loosen: '放宽',
  // Moving a space to another organization ends its access.
  moveEnds: (org: string) => withName('空间将不再对', org, '开放。'),

  // The access went away while a page was open.
  lost: '你已无权访问此页面。',
  copyText: '复制我的文本',
  textCopied: '已复制文本',
}
