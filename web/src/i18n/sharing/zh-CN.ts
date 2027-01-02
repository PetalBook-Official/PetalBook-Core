import { withName } from '../spacing.ts'

export const sharingZhCN = {
  // The button and the dialog of a page or a space.
  share: '分享…',
  shareTitle: (title: string) => `分享「${title}」`,
  copyLink: '复制链接',
  linkCopied: '已复制链接',
  copyFailed: '无法复制链接。请重试。',
  loadFailed: '无法加载访问权限。',
  retry: '重试',

  // The people with a role, as a list in the dialog.
  people: '有权访问的人',
  peopleLoadFailed: '无法加载成员。',
  addPeople: '按姓名或用户名添加',
  addTitle: (space: string) => `向「${space}」添加成员`,
  showAll: (n: number) => `显示全部 ${n} 项`,
  // Above the list, once it is long.
  searchPeople: '搜索姓名、邮箱、用户名或组',
  noPeopleMatch: '没有匹配的人或组。',
  // The members of a space as one row, in the dialog of a page.
  spaceMembers: (space: string) => `空间「${space}」的成员`,
  byRole: '按各自的角色访问',
  countByRole: (n: number) => `${n} 人，按各自的角色访问`,
  roleOf: (name: string) => withName('', name, '的角色'),
  removeRow: '移除…',
  removeStill: (name: string, org: string) =>
    withName('', name, '在空间中的角色将被移除。') + withName('', org, '的所有成员仍可以打开此空间。'),
  removeInGroup: (name: string) => withName('', name, '自己的角色将被移除，但仍可以通过所在的组打开此空间。'),
  // In place of the name of the organization, where it is not known.
  theOrganization: '组织',
  done: '完成',

  // General access: who may open a space beside those people, and what they may do. In the dialog, the members and a
  // new space.
  general: '常规访问权限',
  who: '谁可以访问',
  whoMembers: '仅空间成员',
  whoMembersAbout: '只有在空间中有角色的人和组可以访问。',
  whoOrganization: (org: string) => withName('', org, '的所有成员'),
  whoOrganizationAbout: '可以通过地址打开，也可以在「对组织开放」列表中找到。',
  what: '可以做什么',
  canReadAbout: '阅读全部页面、附件和历史版本。',
  canEditAbout: '还可以新建、更改、移动和删除页面。',
  // The step of the space's link: what each level gives, and who and what in one sentence.
  canReadLinkAbout: '阅读全部页面和附件。',
  canEditLinkAbout: '还可以新建、更改、移动和删除页面，并查看历史版本。',
  linkRead: '持有链接的已登录用户可以阅读',
  linkEdit: '持有链接的已登录用户可以编辑',
  read: (org: string) => withName('', org, '的所有成员可以阅读'),
  edit: (org: string) => withName('', org, '的所有成员可以编辑'),
  canRead: '可以阅读',
  canEdit: '可以编辑',
  // `now` is what counts in place of the choice kept: one of these sentences.
  limitedBySite: (now: string) => `当前生效：${now}。受站点管理员限制。`,
  limitedByOrganization: (now: string) => `当前生效：${now}。受组织管理员限制。`,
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
  linkTitle: '分享整个空间？',
  linkText: (space: string) =>
    `本站任何账号只要持有链接，即可阅读「${space}」的全部页面和附件，包括以后添加的页面。链接可以被转发。`,
  linkEditText: (space: string) =>
    `本站任何账号只要持有链接，即可阅读、更改、移动和删除「${space}」的全部页面（包括以后添加的页面），并查看附件和历史版本。链接可以被转发。`,
  // The question before somebody who opened the link of the space is blocked.
  blockText: '对方将无法再通过此空间的任何链接打开它。以成员身份拥有的访问权限不受影响。',
  openedNote: '管理此空间分享设置的人可以看到你打开过它。',
  back: '返回',
  cancel: '取消',
  saved: '已更改常规访问权限',
  closed: '空间已改为仅成员可以访问',
  saveFailed: '无法更改常规访问权限',

  manageMembers: '管理成员',
  // Over the pages of a space the person is no member of.
  notMember: '你不是此空间的成员。',
  // Where the organization's name is not known (a view as a person).
  readNameless: '组织的所有成员可以阅读',
  editNameless: '组织的所有成员可以编辑',
  // Over the pages of a space the person has by its link.
  byLinkRead: '通过链接阅读',
  byLinkEdit: '通过链接编辑',

  // "All spaces": the tabs, and the list of the spaces that are open.
  mine: '我的空间',
  openTab: '对组织开放',
  searchOpen: '搜索对组织开放的空间',
  openLoadFailed: '无法加载对组织开放的空间。',
  showMore: '显示更多',
  moreLoadFailed: '无法加载更多空间。',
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
  cardNote: '页面和空间可分享的范围，以及新空间的默认设置。',
  forceTitle: (org: string) => withName('开放', org, '的所有空间？'),
  forceTitleSite: '开放所有组织的所有空间？',
  forceEditTitle: (org: string) => withName('允许', org, '的所有成员编辑所有空间？'),
  forceEditTitleSite: '允许各组织的所有成员编辑本组织的所有空间？',
  forceText: (access: 'read' | 'edit', org?: string) =>
    `${org ? withName('', org, '的所有成员') : '各组织的所有成员'}可以${access === 'edit' ? '阅读、更改、移动和删除' : '阅读'}${org ? '' : '本组织'}所有空间的全部页面，包括现有空间和成员很少的空间。个人空间不会开放。`,
  force: '全部开放',
  forceEdit: '允许',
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
