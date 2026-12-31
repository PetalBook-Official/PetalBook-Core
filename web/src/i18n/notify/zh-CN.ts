// The words of the notification center. The sentence of a notification is written here, in the person's language, from
// the facts the server stored (the server keeps no prose).
export const notifyZhCN = {
  bell: {
    label: '通知',
    unread: (n: number) => (n >= 100 ? '通知，99 条以上未读' : `通知，${n} 条未读`),
    count: (n: number) => (n >= 100 ? '99+' : String(n)),
  },
  title: '通知',
  markAll: '全部标为已读',
  viewAll: '查看全部通知 →',
  empty: '没有新通知',
  emptyHelp: '空间出现问题、你被加入空间或同步出现故障时，通知会显示在这里。',
  emptyUnread: '没有未读的通知',
  emptyKind: '此类型还没有通知',
  loadFailed: '通知加载失败。',
  retry: '重试',
  more: '显示更早的通知',
  loading: '加载中…',
  filterLabel: '按类型筛选',
  filters: {
    all: '全部',
    unread: '未读',
    problems: '问题',
    invite: '邀请',
    mention: '提到我',
    sync: '同步',
    todo: '提醒',
    space_taken_over: '空间被接管',
    space_transferred: '空间被转让',
    space_refetched: '空间被重新拉取',
    account_changed: '账号变更',
    password_set: '密码',
    email_released: '邮箱',
    viewed_as: '以你的身份查看',
    link_reauth: '关联账号',
    domain_lapsed: '邮箱域名',
    join_requested: '加入申请',
    emergency_signin: '应急进入',
    emergency_unready: '应急账号不可用',
    emergency_action: '应急进入后的改动',
    quota_near: '近上限',
    quota_over: '超出上限',
    attachments_auto_removed: '附件已自动清理',
    publishing_taken_down: '公开页面被下线',
    publishing_failed: '发布失败',
    publishing_withheld: '公开页面未显示',
    pages_left_on_github: '页面留在了 GitHub 上',
    space_moved_tenant: '空间迁移到其他组织',
    tenant_merged: '组织已合并',
    feedback_received: '新的反馈',
    feedback_reply: '你的反馈有了回复',
    export_ready: '导出已就绪',
    export_failed: '导出失败',
    report_received: '新的举报',
    report_closed: '你的举报已处理',
    moderation_notice: '管理员的处理决定',
    announcement: '公告',
    join_approved: '已加入',
    page_shared: '页面分享',
    offline_copy_removal: '移除离线副本',
    account_deletion_canceled: '账号删除已取消',
    app_disconnected: '应用断开连接',
    storage_due: '迁移期限',
    storage_moved: '迁移结果',
  },
  unreadMark: '未读',
  moreProblems: (n: number) => `还有 ${n} 个空间有问题。`,
  ongoing: '仍未解决',
  markRead: '标为已读',
  historyHelp: '此处显示更早的通知。已读通知保留 30 天，所有通知最长保留半年。',
  items: {
    unknown: '新通知',
    problems: {
      title: (space: string, n: number) => `「${space}」有 ${n} 个问题`,
      body: (what: string) => `${what}。点击查看并处理。`,
      kinds: {
        no_id: (n: number) => `${n} 个文件没有 id`,
        duplicate_id: (n: number) => `${n} 个页面的 id 重复`,
        bad_header: (n: number) => `${n} 页的头部格式有误`,
        type_mismatch: (n: number) => `${n} 个字段的值与类型不符`,
        not_in_type: (n: number) => `${n} 个字段不在类型里`,
        broken_link: (n: number) => `${n} 个链接失效`,
        broken_anchor: (n: number) => `${n} 个标题链接失效`,
        missing_asset: (n: number) => `${n} 个附件缺失`,
        duplicate_title: (n: number) => `${n} 个标题重复`,
        icon_invalid: () => '空间图标无法显示',
      },
      join: '，',
    },
    invite: {
      // (A name that ends in Latin letters or digits has a space after it.)
      title: (by: string, space: string) => `${by}${/[\p{Script=Latin}\d]$/u.test(by) ? ' ' : ''}将你加入「${space}」`,
      titleNoName: (space: string) => `已加入空间「${space}」`,
      body: (role: string) => `你在该空间的角色是${role}。点击即可打开。`,
      roles: { owner: '所有者', editor: '编辑者', viewer: '查看者' },
    },
    sync: {
      failedTitle: (space: string) => `「${space}」的同步出现问题`,
      okTitle: (space: string) => `「${space}」的同步已恢复`,
      okBody: '连接已恢复，积压的修改将继续推送。',
      failedBody: {
        auth: '远端未接受当前的授权，需要重新连接。',
        hostkey: '远端服务器的主机密钥已变更，需要你确认。',
        clone: '无法打开远端仓库。请检查地址和权限。',
        rewritten: '远端的历史被改写，需要你决定接受还是保留。',
        connection_expired: 'GitHub 授权已过期，需要重新连接。',
        connection_missing: '同步所用的连接已不存在，请改用其他连接。',
        fallback: '连接远端时出错。点击查看详情。',
      },
    },
    mention: { title: '页面中提到了你', body: '点击查看。' },
    pageShared: {
      title: (by: string, title: string) => `${by} 与你分享了「${title}」`,
      invited: (by: string) => `${by} 与你分享了一个页面`,
      body: (edit: boolean) => (edit ? '你可以阅读和编辑此页面。' : '你可以阅读此页面。'),
      accept: '打开以接受邀请。',
      untitled: '未命名页面',
    },
    offlineCopyRemoval: {
      title: (space: string) => (space ? `「${space}」的离线副本将被移除` : '离线副本将被移除'),
      body: (device: string, unsent: boolean) =>
        `组织管理员已要求移除。${device ? `「${device}」` : '该设备'}下次连接时，其上的副本将被删除${unsent ? '，尚未发送的改动将丢失' : ''}。`,
    },
    todo: {
      title: (title: string) => `提醒：${title}`,
      body: (space: string, when: string) => (space ? `${space} · ${when}` : when),
      late: '因服务器暂不可用，此提醒延后发送。',
      pageGone: '此页面已被删除。',
    },
    accountChanged: {
      title: (by: string) => (by ? `${by} 修改了你的账号` : '账号信息已修改'),
      body: (fields: string) => `改动的内容：${fields}。打开个人资料查看。`,
      fields: { name: '姓名', username: '用户名', email: '邮箱', emailVerified: '邮箱验证状态' },
      join: '、',
    },
    passwordSet: {
      title: (by: string) => (by ? `${by} 为你设置了临时密码` : '临时密码已设置'),
      body: '你已在所有设备上退出登录。请使用该密码登录，然后设置你自己的密码。',
    },
    appDisconnected: {
      admin: '管理员停用了你的应用或令牌',
      space: (space: string) => `第三方应用不能再使用空间「${space}」`,
      organization: (name: string) => `组织：${name}。`,
      names: (apps: string) => `${apps}。`,
      revoked: (n: number) => `已撤销 ${n} 个 API 令牌。`,
      blocked: '这些应用不能再次连接。',
    },
    deletionCanceled: {
      title: '账号删除已取消',
      body: '「通过 Apple 登录」终止后，账号曾计划删除；你登录后，删除已取消。建议添加其他登录方式，以免无法登录账号。',
    },
    emailReleased: {
      title: (email: string) => `邮箱「${email}」已转至其他账号`,
      body: '该邮箱此前未经验证，现已由其他账号验证。请在个人资料中设置新的邮箱。',
    },
    linkReauth: {
      title: (name: string) => `需要重新连接 ${name} 账号`,
      body: (login: string) =>
        login
          ? `${login} 的授权无法续期：访问已被撤销或已到期。通过它同步的空间会等你重新连接后再继续。`
          : '授权已被撤销或已到期。通过它同步的空间会等你重新连接后再继续。',
    },
    domainLapsed: {
      title: (domain: string) => `${domain} 已不再处于已验证状态`,
      body: (since: string) =>
        since
          ? `自 ${since} 起未找到该域名的 DNS 记录，认领已失效。请生成新的验证码，重新发布记录并检查。`
          : '连续 7 天未找到该域名的 DNS 记录，认领已失效。请生成新的验证码，重新发布记录并检查。',
    },
    emergencySignin: {
      title: (name: string) => `${name} 用应急账号进入了组织`,
      body: (until: string) =>
        `已绕过单点登录：本次进入只能使用组织的管理功能，有效期至 ${until}。如果此操作未经同意，请检查组织的成员和设置。`,
    },
    emergencyUnready: {
      title: (name: string) => `${name} 不再是可用的应急账号`,
      body: '该账号原为唯一可用的应急账号，而组织要求单点登录：身份提供方出现故障时，将无法进入组织。请指定其他应急账号，或请对方重新添加通行密钥。',
    },
    emergencyAction: {
      title: (name: string) => `${name} 在应急进入时更改了登录方式`,
      body: (what: string) =>
        `${what}。要求单点登录时，应急进入仅持续一小时、只能使用管理功能；这项改动使该限制失效。如果此操作未经同意，请检查登录设置。`,
      what: {
        sso_only_off: '关闭了「只许单点登录」',
        provider_disabled: '停用了一个登录方式',
        provider_deleted: '删除了一个登录方式',
        sign_in_off: '一项改动使单点登录无法再登录任何人',
      } as Record<string, string>,
    },
    quotaNear: {
      title: (what: string, scope: string) => (scope === 'tenant' ? `组织的${what}接近上限` : `你的${what}接近上限`),
      body: (used: string, limit: string, org: string) =>
        `${org ? `${org}：` : ''}已用 ${used}，上限 ${limit}。超过之后，计入它的空间会变成只读。`,
      spacesTitle: (scope: string) => (scope === 'tenant' ? '组织的空间数已达上限' : '你的空间数已达上限'),
      spaces: (limit: string, org: string) => `${org ? `${org}：` : ''}已有 ${limit} 个空间。如需新建，请先删除一个。`,
    },
    quotaOver: {
      title: (what: string, scope: string) =>
        scope === 'tenant' ? `组织的${what}已超出上限` : `你的${what}已超出上限`,
      body: (used: string, limit: string, org: string) =>
        `${org ? `${org}：` : ''}已用 ${used}，上限 ${limit}。计入该用量的空间现为只读：可以阅读和删除，不能保存或添加。`,
      spaces: (used: string, limit: string, org: string) =>
        `${org ? `${org}：` : ''}已有 ${used} 个空间，上限 ${limit}，不能再新建空间。`,
    },
    autoRemoved: {
      title: (space: string) => `${space} 的附件已自动清理`,
      body: (count: number, bytes: string) => `已清理 ${count} 个没有被页面引用的文件（${bytes}）。30 天内可恢复。`,
    },
    // Spaces that have to be moved to a repository of one's own by a day. `org` is the organization's name when the
    // notice is for its administrators, '' for a person's own spaces.
    storageDue: {
      what: { notes: '笔记', assets: '附件', both: '笔记和附件' },
      title: {
        start: (what: string, org: string) => (org ? `${org}：${what}需要迁移到仓库` : `${what}需要迁移到你自己的仓库`),
        week: (what: string, org: string) => `${org ? `${org}：` : ''}还有 7 天迁移${what}`,
        day: (what: string, org: string) => `${org ? `${org}：` : ''}还有 1 天迁移${what}`,
        overdue: (what: string, org: string) => `${org ? `${org}：` : ''}${what}的迁移期限已过`,
        extended: (what: string, org: string) => `${org ? `${org}：` : ''}${what}的迁移期限已延长`,
      },
      // One day for all of it.
      by: (n: number, what: string, date: string, org: string) =>
        `${org ? '组织' : '你'}有 ${n} 个空间需要在 ${date}前把${what}迁移到${org ? '组织的' : '你自己的'}仓库。`,
      newDay: (n: number, what: string, date: string, org: string) =>
        `新的期限是 ${date}。${org ? '组织' : '你'}有 ${n} 个空间需要把${what}迁移到${org ? '组织的' : '你自己的'}仓库。`,
      // A day for the notes and another for the attachments.
      both: (n: number, notes: string, assets: string, org: string) =>
        `${org ? '组织' : '你'}有 ${n} 个空间需要迁移到${org ? '组织的' : '你自己的'}仓库。笔记的期限是 ${notes}，附件的期限是 ${assets}。`,
      passed: (n: number, date: string, org: string) => `${org ? '组织' : '你'}有 ${n} 个空间已过期限（${date}）。`,
      // Both days have passed, and they differ.
      passedBoth: (n: number, notes: string, assets: string, org: string) =>
        `${org ? '组织' : '你'}有 ${n} 个空间已过期限。笔记的期限是 ${notes}，附件的期限是 ${assets}。`,
      after: {
        notes: '这些空间现在为只读，迁移完成后即可恢复。内容不会被删除。',
        assets: '这些空间现在不能添加或替换附件，可以移除。迁移完成后即可恢复。内容不会被删除。',
        apart: '笔记过期后空间为只读，附件过期后不能添加或替换附件，可以移除。内容不会被删除。',
      },
    },
    storageMoved: {
      title: (done: number, failed: number) =>
        failed === 0 ? '空间迁移完成' : done === 0 ? '空间迁移失败' : '空间迁移结束，部分失败',
      done: (n: number) => `${n} 个空间已迁移到你自己的仓库。`,
      failed: (n: number) => `${n} 个空间迁移失败，可以重试。`,
    },
    quotaWhat: { spaces: '空间数', bytes: '磁盘', pages: '页数' } as Record<string, string>,
    joinRequested: {
      title: (name: string) => `${name} 申请加入`,
      body: (domain: string) => `对方使用 ${domain} 的邮箱注册。请在组织的登录设置中批准或拒绝。`,
    },
    joinApproved: {
      title: (tenant: string) => `已加入组织 ${tenant}`,
      body: (by: string) => (by ? `${by} 批准了你的加入申请。` : '你的加入申请已获批准。'),
      byDomain: (domain: string) => `你已验证的 ${domain} 邮箱地址使你加入了该组织。`,
    },
    viewedAs: {
      title: (by: string) => (by ? `${by} 以你的身份查看了应用` : '管理员以你的身份查看了应用'),
      body: (reason: string) => (reason ? `只读，未修改任何内容。原因：${reason}` : '只读，未修改任何内容。'),
    },
    takeover: {
      takenTitle: (by: string, space: string) => `${by} 接管了「${space}」`,
      transferredTitle: (by: string, space: string) => `${by} 转让了「${space}」`,
      body: (reason: string) => (reason ? `你现在是它的编辑者。原因：${reason}` : '你现在是它的编辑者。'),
    },
    refetched: {
      title: (space: string) => `「${space}」已从远程仓库重新拉取`,
      nothing: '服务器上它的仓库已丢失。空间已恢复为远程仓库中的状态，没有需要另外保存的内容。',
      lost: '服务器上它的仓库已丢失。空间已恢复为远程仓库中的状态。',
      unkept: (n: number) => `残留目录里有 ${n} 项无法读取，仍留在服务器上的一个文件夹里。请联系管理员查看。`,
      kept: (files: number) =>
        `服务器上它的仓库已丢失。空间已恢复为远程仓库中的状态。在残留目录中找到的 ${files} 个文件只保存在服务器上，未推送，也不在空间中。请联系管理员查看。`,
    },
    spaceMoved: {
      title: (space: string, from: string, to: string, removed: boolean) =>
        removed ? `「${space}」已从 ${from} 迁移到 ${to}，你不再有权访问它` : `「${space}」已从 ${from} 迁移到 ${to}`,
    },
    tenantMerged: {
      title: (from: string, to: string) => `${from} 已合并到 ${to}`,
    },
    feedbackReceived: {
      title: (site: boolean, n: number) => (site ? `${n} 条发给服务器管理员的新反馈` : `${n} 条发给你所在组织的新反馈`),
    },
    exportReady: {
      title: (name: string) => `「${name}」的导出已就绪`,
      body: (size: string, until: string, missing: number) =>
        `${until ? `${size}，保留到 ${until}。` : `${size}。`}${missing > 0 ? `有 ${missing} 个附件未能包含在内。` : ''}`,
    },
    exportFailed: {
      title: (name: string) => `「${name}」的导出生成失败`,
    },
    accountDataReady: {
      title: '账号数据已就绪',
    },
    accountDataFailed: {
      title: '账号数据生成失败',
    },
    feedbackReply: {
      title: (kind: string) => `提交的${kind}已有回复`,
      kinds: { problem: '问题', idea: '想法', question: '疑问' } as Record<string, string>,
      fallbackKind: '反馈',
    },
  },
  app: {
    heading: '系统通知',
  },
  // Notices to a closed app or browser (docs/api.md, "Push").
  push: {
    device: '此设备',
    heading: '关闭后也接收通知',
    enable: '开启通知',
    disable: '关闭通知',
    on: '已开启',
    off: '未开启',
    denied: '已被浏览器阻止。请在地址栏旁的站点设置中允许。',
    refused: '已在系统设置中关闭',
    notOffered: '此服务器仅支持打开时通知',
    homeScreen: '添加到主屏幕后可开启',
    unavailable: '此设备无法在 PetalBook 关闭时接收通知。待办提醒仍会显示。',
    settings: '打开系统设置',
    failed: '无法开启通知',
    saveFailed: '无法保存通知设置',
    gone: '该通知已不存在或无权查看',
    groupsHeading: '通知内容',
    groupsHelp: '适用于你登录的所有设备。关闭待办提醒后，手机也不再提醒。',
    groups: {
      shares: '分享、邀请和提及',
      reminders: '待办提醒',
      account: '账号与安全',
      announcements: '紧急公告',
      results: '其他通知',
    },
    details: '显示详细内容',
    detailsHelp:
      '详细内容指相关的人和内容，经过加密，Apple 和 Google 无法读取；锁屏时是否显示取决于设备的设置。待办提醒始终显示待办名和空间名。',
  },
  browser: {
    heading: '浏览器通知',
    onWhileOpen: '已开启，仅在打开时通知',
    unsupported: '此浏览器不支持网页通知。',
    insecure: '网页通知仅可在 https 或 localhost 下使用。',
    count: (n: number) => `${n} 条新通知`,
  },
}
