// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

import { withName } from '../spacing.ts'

export const sharingZhTW = {
  // The button and the dialog of a page or a space.
  share: '分享…',
  shareTitle: (title: string) => `分享「${title}」`,
  copyLink: '複製連結',
  linkCopied: '已複製連結',
  copyFailed: '無法複製連結。請重試。',
  loadFailed: '無法載入存取權限。',
  retry: '重試',

  // The people with a role, as a list in the dialog.
  people: '有權存取的人',
  peopleLoadFailed: '無法載入成員。',
  addPeople: '依姓名或使用者名稱新增',
  addTitle: (space: string) => `向「${space}」新增成員`,
  showAll: (n: number) => `顯示全部 ${n} 項`,
  // Above the list, once it is long.
  searchPeople: '搜尋姓名、電子郵件、使用者名稱或群組',
  noPeopleMatch: '沒有相符的人或群組。',
  // The members of a space as one row, in the dialog of a page.
  spaceMembers: (space: string) => `空間「${space}」的成員`,
  byRole: '依各自的角色存取',
  countByRole: (n: number) => `${n} 人，依各自的角色存取`,
  roleOf: (name: string) => withName('', name, '的角色'),
  removeRow: '移除…',
  removeStill: (name: string, org: string) =>
    withName('', name, '在空間中的角色將被移除。') + withName('', org, '的所有成員仍可以開啟此空間。'),
  removeInGroup: (name: string) => withName('', name, '自己的角色將被移除，但仍可以透過所在的群組開啟此空間。'),
  // In place of the name of the organization, where it is not known.
  theOrganization: '組織',
  done: '完成',

  // General access: who may open a space beside those people, and what they may do. In the dialog, the members and a
  // new space.
  general: '一般存取權',
  who: '誰可以存取',
  whoMembers: '僅空間成員',
  whoMembersAbout: '只有在空間中有角色的人和群組可以存取。',
  whoOrganization: (org: string) => withName('', org, '的所有成員'),
  whoOrganizationAbout: '可以透過地址開啟，也可以在「對組織開放」清單中找到。',
  what: '可以做什麼',
  canReadAbout: '閱讀全部頁面、附件和版本記錄。',
  canEditAbout: '還可以新增、變更、移動和刪除頁面。',
  // The step of the space's link: what each level gives, and who and what in one sentence.
  canReadLinkAbout: '閱讀全部頁面和附件。',
  canEditLinkAbout: '還可以新增、變更、移動和刪除頁面，並檢視版本記錄。',
  linkRead: '持有連結的已登入使用者可以閱讀',
  linkEdit: '持有連結的已登入使用者可以編輯',
  read: (org: string) => withName('', org, '的所有成員可以閱讀'),
  edit: (org: string) => withName('', org, '的所有成員可以編輯'),
  canRead: '可以閱讀',
  canEdit: '可以編輯',
  // `now` is what counts in place of the choice kept: one of these sentences.
  limitedBySite: (now: string) => `目前生效：${now}。受網站管理員限制。`,
  limitedByOrganization: (now: string) => `目前生效：${now}。受組織管理員限制。`,
  // A choice that cannot be picked, as the settings are.
  notAllowedBySite: '網站管理員不允許此選項。',
  notAllowedByOrganization: '組織管理員不允許此選項。',
  forced: '由管理員為所有空間統一設定。',
  // The layer's own note, after the line that names it.
  note: (text: string) => `說明：${text}`,
  readOnly: '你可以檢視存取權限。管理此空間成員的人可以變更。',
  narrowOnly: '你不是此空間的成員，因此只能縮小存取範圍。如需擴大，請先接管空間。',
  // The same, under a choice that would widen it.
  narrowOnlyShort: '需要先接管空間。',
  personalSpace: '個人空間只屬於你，不能對組織開放。',
  noOrganization: '這個空間不屬於任何組織，不能對組織開放。',

  // Before the access becomes wider (a second step of the dialog), and after a change.
  openTitle: (space: string, org: string) => `${withName('對', org, '開放')}「${space}」？`,
  openText: (org: string) =>
    withName('', org, '的所有成員可以閱讀其中的全部頁面、附件和版本記錄，包括以後新增的頁面。'),
  open: '開放',
  editTitle: (space: string, org: string) => `${withName('允許', org, '的所有成員編輯')}「${space}」？`,
  editText: (org: string) => withName('', org, '的所有成員可以閱讀、變更、移動和刪除其中的全部頁面。'),
  allow: '允許',
  linkTitle: '分享整個空間？',
  linkText: (space: string) =>
    `本站任何帳號只要持有連結，即可閱讀「${space}」的全部頁面和附件，包括以後新增的頁面。連結可能會被轉傳。`,
  linkEditText: (space: string) =>
    `本站任何帳號只要持有連結，即可閱讀、變更、移動和刪除「${space}」的全部頁面（包括以後新增的頁面），並檢視附件和版本記錄。連結可能會被轉傳。`,
  // The question before somebody who opened the link of the space is blocked.
  blockText: '對方將無法再透過此空間的任何連結開啟它。以成員身分擁有的存取權限不受影響。',
  openedNote: '管理此空間分享設定的人可以看到你開啟過它。',
  back: '返回',
  cancel: '取消',
  saved: '已變更一般存取權',
  closed: '空間已改為僅成員可以存取',
  saveFailed: '無法變更一般存取權',

  manageMembers: '管理成員',
  // Over the pages of a space the person is no member of.
  notMember: '你不是此空間的成員。',
  // Where the organization's name is not known (a view as a person).
  readNameless: '組織的所有成員可以閱讀',
  editNameless: '組織的所有成員可以編輯',
  // Over the pages of a space the person has by its link.
  byLinkRead: '透過連結閱讀',
  byLinkEdit: '透過連結編輯',

  // "All spaces": the tabs, and the list of the spaces that are open.
  mine: '我的空間',
  openTab: '對組織開放',
  searchOpen: '搜尋對組織開放的空間',
  openLoadFailed: '無法載入對組織開放的空間。',
  showMore: '顯示更多',
  moreLoadFailed: '無法載入更多空間。',
  noneOpen: (org: string) => withName('尚無對', org, '所有成員開放的空間。'),
  noMatch: '沒有相符的空間。',
  listed: '已在我的空間中',
  add: '新增到我的空間',
  addNamed: (space: string) => `將「${space}」新增到我的空間`,
  remove: '從我的空間移除',
  removeNamed: (space: string) => `將「${space}」從我的空間移除`,
  added: (space: string) => `已將「${space}」新增到我的空間`,
  removed: (space: string) => `已將「${space}」從我的空間移除`,
  addFailed: '無法新增到我的空間',
  removeFailed: '無法從我的空間移除',
  openTo: (org: string) => withName('對', org, '開放'),

  // The console: the card of the three settings, and the questions before one of them opens something.
  cardNote: '頁面和空間可分享的範圍，以及新空間的預設設定。',
  forceTitle: (org: string) => withName('開放', org, '的所有空間？'),
  forceTitleSite: '開放所有組織的所有空間？',
  forceEditTitle: (org: string) => withName('允許', org, '的所有成員編輯所有空間？'),
  forceEditTitleSite: '允許各組織的所有成員編輯本組織的所有空間？',
  forceText: (access: 'read' | 'edit', org?: string) =>
    `${org ? withName('', org, '的所有成員') : '各組織的所有成員'}可以${access === 'edit' ? '閱讀、變更、移動和刪除' : '閱讀'}${org ? '' : '本組織'}所有空間的全部頁面，包括現有空間和成員很少的空間。個人空間不會開放。`,
  force: '全部開放',
  forceEdit: '允許',
  loosenTitle: '放寬此限制？',
  loosenText: '之前選擇、目前未生效的共用將重新生效。',
  loosen: '放寬',
  // Moving a space to another organization ends its access.
  moveEnds: (org: string) => withName('空間將不再對', org, '開放。'),

  // The access went away while a page was open.
  lost: '你已無權存取此頁面。',
  copyText: '複製我的文字',
  textCopied: '已複製文字',
}
