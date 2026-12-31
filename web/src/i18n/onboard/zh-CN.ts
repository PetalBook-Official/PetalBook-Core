// The words of the first-sign-in tour, the connect-your-repository guide and the help.
export const onboardZhCN = {
  help: {
    label: '帮助',
    center: '帮助中心',
    apps: '下载应用',
    tour: '新手引导',
    repo: '连接自己的仓库：分步说明',
    admin: '管理员须知',
  },
  tour: {
    title: '新手引导',
    step: (i: number, n: number) => `第 ${i} 步，共 ${n} 步`,
    next: '下一步',
    back: '上一步',
    skip: '跳过',
    finish: '开始使用',
    skipHelp: '可随时跳过，之后可重新打开。',
    // The last step where there is no account menu (no accounts, or a view as another person).
    doneAlone: '如需再次查看，请打开「设置」中的「关于」。',
    steps: {
      welcome: {
        title: '欢迎使用 PetalBook',
        body: '用一分钟了解如何写第一页以及如何找回它。如不需要，请点击「跳过」。',
      },
      page: {
        title: '新建一页',
        body: '点击侧边栏的「快速记录」（手机上为屏幕底部的「新建」）即可记下一条内容，也可在文件夹中点击「新建」添加一页。每一页都是一个普通的 Markdown 文件，保存在空间的仓库中，不会被锁定在这个应用里。',
        action: '打开快速记录',
      },
      editor: {
        title: '写作',
        body: '编辑时自动保存。选中文字会出现格式工具栏；右上角可切换到源码模式；标签、来源等信息在页面的属性面板中修改，只能修改值，不会破坏头部。',
      },
      favorites: {
        title: '收藏',
        body: '将鼠标悬停在文件夹列表的某一行上，右侧会淡入一个星标，点击即可收藏，收藏的页面显示在侧边栏上方。在手机上星标始终显示，只是颜色较淡。',
      },
      search: {
        title: '搜索',
        body: (keys: string) =>
          `按 ${keys}，或点击侧边栏顶部的搜索框（手机上为屏幕底部的「搜索」），可按标题、正文、标签和来源搜索，也可按日期筛选。`,
        action: '打开搜索',
      },
      repo: {
        title: '连接你自己的仓库',
        bodyAsked:
          '这个站点建议你的空间连接你自己的 Git 仓库，使你的内容在你自己手中也保留一份。共有两步需要你操作，下面逐步说明。',
        bodyForced:
          '这个站点要求你的空间连接你自己的 Git 仓库，在连接之前空间为只读。共有两步需要你操作，下面逐步说明。',
        action: '逐步操作',
      },
      admin: {
        title: '管理员须知',
        body: '每日文案默认关闭：到「管理后台 → 每日文案」中启用一个内置接口，或添加自己的文案，首页才会每天显示一句。用户、存储和登录方式也在管理后台中设置。',
        action: '打开每日文案',
      },
      done: {
        title: '引导结束',
        body: '如需再次查看，请打开侧边栏底部的账号菜单，选择「帮助」；手机上位于「我的」中。',
      },
    },
    // In place of the steps above where they would name what is not there. phone: the bar at the bottom, no sidebar.
    // tablet: the sidebar, but no pointer that hovers and no keyboard.
    phone: {
      welcome: '用一分钟了解如何写第一页以及如何找回它。如不需要，请点按「跳过」。',
      page: '点按屏幕底部的「新建」，即可新建页面或快速记录；打开某个文件夹后新建的页面，会保存在该文件夹中。每一页都是一个普通的 Markdown 文件，保存在空间的仓库中，不会被锁定在这个应用里。',
      editor:
        '编辑时自动保存。格式工具位于键盘上方的工具栏中；点按右上角的按钮可切换到源码模式；标签、来源等信息在页面的属性面板中修改，只能修改值，不会破坏头部。',
      favorites:
        '点按页面右上角的星标即可收藏；也可在列表中长按某个页面或文件夹，在菜单中选择「收藏」。收藏的内容显示在首页。',
      search: '点按屏幕底部的「搜索」，可按标题、正文、标签和来源搜索，也可按日期筛选。',
      done: '如需再次查看，请点按屏幕底部的「我的」，然后打开「帮助」。',
    },
    tablet: {
      welcome: '用一分钟了解如何写第一页以及如何找回它。如不需要，请点按「跳过」。',
      page: '点按侧边栏的「快速记录」即可记下一条内容，也可在文件夹中点按「新建」添加一页。每一页都是一个普通的 Markdown 文件，保存在空间的仓库中，不会被锁定在这个应用里。',
      editor:
        '编辑时自动保存。格式工具位于页面上方的工具栏中；点按右上角的按钮可切换到源码模式；标签、来源等信息在页面的属性面板中修改，只能修改值，不会破坏头部。',
      favorites:
        '点按页面右上角的星标即可收藏；也可在列表中长按某个页面或文件夹，在菜单中选择「收藏」。收藏的内容显示在侧边栏上方。',
      search: '点按侧边栏顶部的搜索框，可按标题、正文、标签和来源搜索，也可按日期筛选。',
      done: '如需再次查看，请打开侧边栏底部的账号菜单，选择「帮助」。',
    },
  },
  repo: {
    title: '连接你自己的仓库',
    whyTitle: '为什么要连',
    whyAsked: (when: string) =>
      `站点建议你的空间连接你自己的 Git 仓库，使内容在你自己手中保留一份。请在 ${when} 之前完成连接，目前不影响写作。`,
    whyForced: '站点要求你的空间连接你自己的 Git 仓库。连接之前，这个空间为只读；连接后即可继续写入。',
    byProvider: (name: string) => `要求使用的平台是 ${name}。`,
    anyProvider: '可以使用站点支持的任何平台。',
    stepsTitle: '需要完成的步骤',
    stepOf: (i: number, n: number) => `第 ${i} 步，共 ${n} 步`,
    done: '已完成',
    todo: '未完成',
    now: '当前步骤',
    auto: '自动完成',
    connect: {
      title: (name: string) => `连接你的 ${name} 账号`,
      what: (name: string) => `点击「去连接」，在设置的「连接」中选择 ${name}，将跳转到 ${name} 的授权页面。`,
      authorize: (name: string) => `授权 PetalBook 读取你在 ${name} 上的账号信息。这一步不会授予它任何仓库的权限。`,
      action: '去连接',
    },
    repo: {
      title: '选择一个仓库，或由 PetalBook 新建一个',
      what: '点击「打开同步设置」，再点击「更改」并选择「自己的仓库」：选择一个已有的空仓库，或由 PetalBook 在你的账号下新建一个。',
      authorize: '在平台的授权页面上，只需授予 PetalBook 对这一个仓库的读写权限（内容），无需授予所有仓库的权限。',
      action: '打开同步设置',
    },
    sync: {
      title: '等待首次同步',
      what: '连接后空间会先同步一次，状态变为「已同步」即完成，无需其他操作。',
    },
    left: (n: number) => (n === 1 ? '还剩最后一步' : `还剩 ${n} 步`),
    helpTitle: '遇到问题？',
    help: '请先查看设置中「同步」页面上的提示，其中会说明问题所在。如果仍无法解决，请将页面上的错误信息发送给你的管理员。',
    nothing:
      '当前没有需要连接仓库的空间：站点没有此要求，或你的空间均已连接。如需自行连接，可随时在设置的「同步」中操作。',
    close: '关闭',
    bannerLeft: (step: string) => `待完成：${step}`,
    bannerAction: '逐步操作',
  },
}
