export const pageSharingZhCN = {
  // The Share dialog of one page.
  who: {
    members: '仅限有权访问的人',
    organization: (org: string) => `${org} 的所有成员`,
    signedIn: '持有链接的已登录用户',
    anyone: '持有链接的任何人',
  },
  about: {
    members: '仅空间成员可以打开。',
    organization: (org: string) => `${org} 的所有成员都可以通过页面地址打开。`,
    signedIn: (org: string) => `本站账号持有链接即可打开，${org} 的所有成员也可以。`,
    signedInNoOrg: '本站账号持有链接即可打开。',
    anyone: '无需登录。',
  },
  // In the menu of who.
  signedInAbout: '需要本站账号。',
  linkSteps: '只有可以管理此空间的人可以选择。',
  openToo: (space: string, org: string) =>
    `空间「${space}」已对 ${org} 的所有成员开放（可以阅读），他们也可以打开此页面。`,
  narrowOnly: '你不是此空间的成员，因此只能收紧权限。如需扩大，请先接管空间。',
  takenDown: '管理员已下架此空间的公开内容，链接暂时无法使用。',
  readOnly: '你可以查看有权访问的人。可以管理此空间成员的人可以更改。',
  loadFailed: '无法加载访问权限。',
  saveFailed: '常规访问权限更改失败',
  saved: '常规访问权限已更改',
  closed: '现在只有空间成员可以打开此页面',
  ownSpace: (space: string) => `空间「${space}」的成员`,

  // The link.
  link: '链接',
  renew: '更换链接',
  renewed: '链接已更换',
  renewFailed: '链接更换失败',
  ends: '有效期',
  endsNever: '永久',
  endsOn: (date: string) => `${date} 到期`,
  endedOn: (date: string) => `已于 ${date} 到期`,
  ends7: '7 天后到期',
  ends30: '30 天后到期',
  endsPick: '选择日期…',
  endDate: '到期日期',
  endsSet: '有效期已更改',
  endsFailed: '有效期更改失败',
  endPast: '请选择今天或以后的日期。',
  set: '确定',
  copyLink: '复制链接',
  linkCopied: '链接已复制',
  copyFailed: '无法复制链接，请重试。',
  done: '完成',

  // The public site.
  site: '同时在空间的公开站点上显示',
  siteAddress: '公开地址',

  // Who opened it.
  opened: (n: number) => `${n >= 1000 ? '1000 人以上' : `${n} 人`}已通过链接访问`,
  openedNone: '查看访问记录',
  openedTitle: '通过链接访问的人',
  openedEmpty: '还没有人通过链接访问。',
  openedFailed: '无法加载访问记录。',
  openedOn: (date: string) => `${date} 访问`,
  block: '阻止访问',
  unblock: '取消阻止',
  blocked: '已阻止',
  blockNamed: (name: string) => `阻止 ${name} 访问`,
  unblockNamed: (name: string) => `取消阻止 ${name}`,
  blockedNow: (name: string) => `已阻止 ${name}`,
  unblocked: (name: string) => `已取消阻止 ${name}`,
  blockFailed: '操作失败',
  showMore: '显示更多',
  blockTitle: (name: string) => `阻止 ${name} 访问？`,
  blockText: '对方将无法通过此页面的任何链接打开它。作为空间或组织成员所拥有的访问权限不受影响。',
  blockAnyone: '对方退出登录后仍然可以阅读此页面。如需避免，请更换链接。',
  replaceLink: '更换链接…',

  // Before it becomes wider.
  ask: {
    organization: {
      title: (org: string) => `与 ${org} 的所有成员分享？`,
      text: (org: string) => `${org} 的所有成员都可以通过页面地址阅读此页面及其使用的文件。`,
      confirm: '分享',
    },
    signedIn: {
      title: '与持有链接的用户分享？',
      text: '本站任何账号只要持有链接，即可阅读此页面及其使用的文件。链接可以被转发。',
      confirm: '启用链接',
    },
    anyone: {
      title: '无需登录即可访问？',
      text: '任何持有链接的人无需登录即可阅读此页面及其使用的文件。链接可以被转发。',
      confirm: '启用链接',
    },
    everyone: (org: string) => `${org} 的所有成员也可以打开。`,
    site: {
      title: '在公开站点上显示？',
      text: '页面将出现在公开站点的列表中。如果站点允许，搜索引擎可能会收录。',
      confirm: '显示',
    },
    renew: {
      title: '更换链接？',
      text: (n: number) => (n > 0 ? `当前链接将失效，已通过它访问的 ${n} 人也将失去访问权限。` : '当前链接将失效。'),
      confirm: '更换',
    },
    revive: { title: '重新启用链接？', confirm: '启用链接' },
  },
  back: '返回',

  // A page opened by its link, or shown on its own.
  reader: {
    signIn: '登录',
    openApp: '打开 PetalBook',
    untitled: '未命名页面',
    updated: (date: string) => `更新于 ${date}`,
    noted: '管理此页面分享设置的人可以看到你打开过它。',
    opening: '正在打开…',
    signInTitle: '登录后即可打开此页面',
    signInText: '此页面仅向已登录的用户开放。',
    finishTitle: '完成登录后即可打开此页面',
    finishText: '你的账号还有一步需要完成。',
    finish: '继续',
    againTitle: '请重新打开链接',
    againText: '请重新打开链接以继续。',
    deadTitle: '此链接无法使用',
    deadText: '链接可能已到期或已更换。请联系发送链接的人。',
    busyTitle: '尝试次数过多',
    busyText: (seconds: number) => (seconds > 0 ? `请在 ${seconds} 秒后重试。` : '请重试。'),
    retry: '重试',
    unreachable: '无法打开页面。',
    goneTitle: '此页面现在无法打开',
    goneText: '页面已删除、链接已停用，或分享设置已更改。',
    proofTitle: (org: string) => `需要通过 ${org} 的验证`,
    proofText: '请先完成组织要求的登录验证，然后再打开此页面。',
    noTitle: '页面不可用',
    content: '页面内容',
    home: '返回首页',
  },

  // "Shared with me".
  shared: {
    title: '与我共享',
    about: '你通过链接打开过、现在仍可阅读的页面。',
    empty: '还没有与你共享的页面。通过链接打开页面后，它会显示在这里。',
    failed: '无法加载与你共享的页面。',
    moreFailed: '无法加载更多页面。',
    search: '按标题搜索',
    noMatch: '没有匹配的页面。',
    opened: (date: string) => `${date} 打开`,
    canRead: '可以阅读',
    remove: '从列表中移除',
    removeNamed: (title: string) => `从列表中移除「${title}」`,
    removeTitle: '从列表中移除？',
    removeText: (title: string) => `「${title}」将从列表中移除。再次打开链接即可恢复。`,
    removeConfirm: '移除',
    removed: (title: string) => `已移除「${title}」`,
    removeFailed: '移除失败',
  },

  // The plan of taking a person out of an organization.
  openedByLink: {
    title: (self: boolean, n: number) => (self ? `你曾通过链接打开过 ${n} 个页面` : `对方曾通过链接打开过 ${n} 个页面`),
    text: (self: boolean) =>
      self
        ? '离开后，页面地址将立即失效，但你仍可能持有链接。'
        : '移除后，页面地址将立即失效，但对方仍可能持有链接。请视需要更换链接。',
    hidden: '你无法阅读的页面',
    more: (n: number) => `另有 ${n} 个页面`,
  },
}
