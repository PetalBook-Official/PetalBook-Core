export const orgsZhCN = {
  // A session for one organization only (its single sign-on signed in to the account by the address's domain).
  scoped: {
    region: '仅限一个组织的登录',
    notice: (org: string) => `本次登录仅适用于 ${org}。`,
    more: '要用账号的其余部分，请使用你的密码或通行密钥登录。',
    signInFully: '完整登录',
  },
  // The settings section: the organizations a person is in, may join and may make.
  title: '组织',
  mine: '我所在的组织',
  none: '你还没有加入任何组织。',
  suspended: '已暂停',
  leave: '离开',
  joinHeading: '可以加入的组织',
  joinNone: '没有可以加入的组织。',
  via: {
    auto: '使用该邮箱地址直接加入',
    request: '提交申请，由管理员决定',
    sso: '通过其单点登录加入',
  },
  joinNow: '加入',
  ask: '申请加入',
  asked: (expires: string) => `申请已提交，有效期至 ${expires}，等待管理员处理。`,
  withdraw: '撤回申请',
  joined: (name: string) => `你已加入 ${name}。`,
  requested: (name: string) => `已向 ${name} 提交申请。`,
  withdrawn: '申请已撤回。',
  joinFailed: '加入失败。',
  createHeading: '创建自己的组织',
  createHelp: '你将成为该组织的管理员。',
  name: '组织名称',
  slug: '地址',
  slugHelp: '2 到 32 个字符：小写字母、数字和连字符。',
  create: '创建组织',
  created: (name: string) => `已创建 ${name}。`,
  createFailed: '创建组织失败。',
  // Leaving, and being taken out: the plan, then the step that names an heir.
  leaveTitle: (name: string) => `离开 ${name}？`,
  leaveHelp: '你在该组织的空间和组中的成员身份，以及绑定该组织的令牌和授权将终止。你的账号及账号中的其他内容不受影响。',
  removeTitle: (name: string) => `把 ${name} 移出这个组织？`,
  removeHelp:
    '该成员在组织的空间和组中的成员身份，以及绑定该组织的令牌和授权将终止。其账号及账号中的其他内容不受影响。',
  planFailed: '无法读取此操作的影响。',
  recycle: '没有其他成员的空间将进入组织的回收站',
  recycleDays: (n: number) => `保留 ${n} 天，期间可恢复。`,
  transfer: '将转交的空间',
  transferTo: (to: string, why: string) => `转交给 ${to}（${why}）`,
  whys: { named: '你指定的', editor: '最早加入的编辑者', heir: '继承人' } as Record<string, string>,
  leaves: '将离开的空间',
  revoke: (tokens: number, grants: number, groups: number) =>
    `${tokens} 个令牌、${grants} 个授权和 ${groups} 个组的成员身份将终止。`,
  onlyWayIn: (org: string) =>
    `你目前只能通过 ${org} 的单点登录登录。离开后将无法再用它登录：请先在设置的「安全」中设置密码或通行密钥。`,
  needsHeir: (leaving: boolean, n: number) =>
    leaving
      ? `有 ${n} 个空间只有你一位所有者，且空间中还有其他成员。离开之前，请为${n === 1 ? '该空间' : '每个空间'}选择一位接手人：`
      : `有 ${n} 个空间只有该成员一位所有者，且空间中还有其他成员。移出之前，请为${n === 1 ? '该空间' : '每个空间'}选择一位接手人：`,
  heirFor: (space: string) => `${space} 的接手人`,
  heirSearch: '按姓名或用户名搜索',
  heirChoose: '选择一个人',
  heirNone: '未找到结果。',
  blockers: {
    last_admin: '组织至少需要保留一位管理员。请先指定另一位管理员。',
    last_emergency_account: '这个组织要求使用单点登录，因此至少需要保留一个应急账号。',
  } as Record<string, string>,
  confirmLeave: '离开',
  confirmRemove: '移出',
  working: '处理中……',
  cancel: '取消',
  left: (name: string) => `你已离开 ${name}。`,
  takenOut: (name: string) => `${name} 已被移出这个组织。`,
  // The page that accepts an invitation, for a person who is signed in.
  accept: {
    heading: (org: string) => `加入 ${org}`,
    asYou: (username: string) => `以 ${username} 的身份加入。`,
    button: (org: string) => `加入 ${org}`,
    joining: '正在加入……',
    done: (org: string) => `你已加入 ${org}。`,
    open: '打开应用',
    signIn: '登录',
    other: '使用其他账号',
  },
}
