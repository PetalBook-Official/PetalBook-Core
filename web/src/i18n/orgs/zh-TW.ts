// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

export const orgsZhTW = {
  // A session for one organization only (its single sign-on signed in to the account by the address's domain).
  scoped: {
    region: '僅限一個組織的登入',
    notice: (org: string) => `本次登入僅適用於 ${org}。`,
    more: '要用帳號的其餘部分，請使用你的密碼或通行密鑰登入。',
    signInFully: '完整登入',
  },
  // The settings section: the organizations a person is in, may join and may make.
  title: '組織',
  intro: '帳號歸你個人所有。加入或離開一個組織，只改變你在該組織中的成員關係，不改變你的帳號。',
  mine: '我所在的組織',
  none: '你還沒有加入任何組織。',
  suspended: '已暫停',
  leave: '離開',
  joinHeading: '可以加入的組織',
  joinHelp: '這些組織接受你已驗證的電子郵件地址所在的網域。',
  joinNone: '沒有可以加入的組織。',
  via: {
    auto: '使用該電子郵件地址直接加入',
    request: '提交申請，由管理員決定',
    sso: '透過其單一登入加入',
  },
  joinNow: '加入',
  ask: '申請加入',
  asked: (expires: string) => `申請已提交，有效期至 ${expires}，等待管理員處理。`,
  withdraw: '撤回申請',
  joined: (name: string) => `你已加入 ${name}。`,
  requested: (name: string) => `已向 ${name} 提交申請。`,
  withdrawn: '申請已撤回。',
  joinFailed: '加入失敗。',
  createHeading: '建立自己的組織',
  createHelp: '你將成為該組織的管理員。',
  name: '組織名稱',
  slug: '地址',
  slugHelp: '2 到 32 個字元：小寫字母、數字和連字號。',
  create: '建立組織',
  created: (name: string) => `已建立 ${name}。`,
  createFailed: '建立組織失敗。',
  // Leaving, and being taken out: the plan, then the step that names an heir.
  leaveTitle: (name: string) => `離開 ${name}？`,
  leaveHelp:
    '你在該組織的空間和群組中的成員身分，以及綁定該組織的權杖和授權將終止。你的帳號及帳號中的其他內容不受影響。',
  removeTitle: (name: string) => `把 ${name} 移出這個組織？`,
  removeHelp:
    '該成員在組織的空間和群組中的成員身分，以及綁定該組織的權杖和授權將終止。其帳號及帳號中的其他內容不受影響。',
  planFailed: '無法讀取此操作的影響。',
  recycle: '沒有其他成員的空間將進入組織的資源回收筒',
  recycleDays: (n: number) => `保留 ${n} 天，期間可還原。`,
  transfer: '將轉交的空間',
  transferTo: (to: string, why: string) => `轉交給 ${to}（${why}）`,
  whys: { named: '你指定的', editor: '最早加入的編輯者', heir: '繼承人' } as Record<string, string>,
  leaves: '將離開的空間',
  revoke: (tokens: number, grants: number, groups: number) =>
    `${tokens} 個權杖、${grants} 個授權和 ${groups} 個群組的成員身分將終止。`,
  onlyWayIn: (org: string) =>
    `你目前只能透過 ${org} 的單一登入來登入。離開後將無法再用它登入：請先在設定的「安全」中設定密碼或通行密鑰。`,
  needsHeir: (leaving: boolean, n: number) =>
    leaving
      ? `有 ${n} 個空間只有你一位擁有者，且空間中還有其他成員。離開之前，請為${n === 1 ? '該空間' : '每個空間'}選擇一位接手人：`
      : `有 ${n} 個空間只有該成員一位擁有者，且空間中還有其他成員。移出之前，請為${n === 1 ? '該空間' : '每個空間'}選擇一位接手人：`,
  heirFor: (space: string) => `${space} 的接手人`,
  heirSearch: '依姓名或使用者名稱搜尋',
  heirChoose: '選擇一個人',
  heirNone: '未找到結果。',
  blockers: {
    last_admin: '組織至少需要保留一位管理員。請先指定另一位管理員。',
    last_emergency_account: '這個組織要求使用單一登入，因此至少需要保留一個緊急帳號。',
  } as Record<string, string>,
  confirmLeave: '離開',
  confirmRemove: '移出',
  working: '處理中……',
  cancel: '取消',
  left: (name: string) => `你已離開 ${name}。`,
  takenOut: (name: string) => `${name} 已被移出這個組織。`,
  // The page that accepts an invitation, for a person who is signed in.
  accept: {
    heading: (org: string) => `加入 ${org}`,
    asYou: (username: string) => `以 ${username} 的身分加入。`,
    button: (org: string) => `加入 ${org}`,
    joining: '正在加入……',
    done: (org: string) => `你已加入 ${org}。`,
    open: '開啟應用程式',
    signIn: '登入',
    other: '使用其他帳號',
  },
}
