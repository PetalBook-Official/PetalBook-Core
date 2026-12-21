export const setupZhCN = {
  // Connecting an account on a platform (GitHub, GitLab, Gitea): the person's own.
  connect: {
    title: (name: string) => `连接你的 ${name} 账号`,
    intro: '按步骤连接。已经装好应用的话，可以用“高级”直接授权。',
    ready: {
      title: (name: string) => `先在 ${name} 上登录`,
      body: (name: string) => `在这个浏览器里登录 ${name}，用你要连接的那个账号。组织里的仓库需要组织所有者同意。`,
      open: (name: string) => `打开 ${name}`,
    },
    app: {
      title: '在 GitHub 上安装并授权',
      body: '点下一步的按钮后会打开 GitHub 的应用页面：选“安装”，再选要给 PetalBook 用的仓库（全部，或只选几个）。安装同时就完成了授权。',
      install: (app: string) => `查看 ${app} 的安装页面`,
    },
    allow: {
      title: (name: string) => `允许 PetalBook 使用你的 ${name} 账号`,
      body: (name: string) => `点“连接”会跳到 ${name} 让你确认。确认后会自动回到这里，账号就连接好了。`,
    },
    back: {
      title: '回到这里',
      body: '连接好之后，这一页会显示你的账号，空间就可以同步到它的仓库。以后随时可以在这里断开。',
    },
  },
  // Installing the GitHub App on an organization.
  org: {
    title: '把 GitHub App 装到组织的账号上',
    intro: '组织的 GitHub 账号要由它的所有者同意。按步骤做，或用“高级”直接填组织名。',
    owner: {
      title: '确认你能安装',
      body: '只有 GitHub 组织的所有者能安装应用。如果你不是所有者，GitHub 会把申请发给所有者，等他们同意后这里才会出现这个组织。',
      open: '打开 GitHub 的组织列表',
    },
    name: {
      title: '填写组织的名称',
      body: '写 GitHub 地址里的那个名称，比如 github.com/acme 就写 acme。',
      needed: '先填好组织名称。',
    },
    go: {
      title: '到 GitHub 安装',
      body: '点“安装”后会打开 GitHub：选择这个组织，再选 PetalBook 可以使用的仓库，确认即可。完成后自动回到这里。',
    },
  },
  // A space's remote repository (the sync settings of a space).
  remote: {
    title: '设置空间的远程仓库',
    intro: '让这个空间的文件同步到一个 Git 仓库。按步骤来；已经有地址和凭据的话，用“高级”直接填写。',
    repo: {
      title: '准备一个空仓库',
      body: '在你的 Git 平台（GitHub、GitLab、Gitea 或自己的服务器）上新建一个仓库，用来放这个空间的文件。可以是空的，也可以已有内容。',
      github: '在 GitHub 新建仓库',
    },
    way: {
      title: '选择 PetalBook 用什么登录',
      body: '推荐 SSH 密钥（只给这一个仓库）；也可以用访问令牌，或用你连接好的 GitHub 账号。',
    },
    key: {
      title: '把公钥加到仓库里',
      body: '在仓库的设置里添加一个“部署密钥”（Deploy key），粘贴下面的公钥，并勾选“允许写入”。',
      copy: '公钥',
      make: '先生成一把密钥。',
    },
    token: {
      title: '创建访问令牌',
      body: '在你的平台上创建一个只能读写这个仓库的访问令牌，权限选“内容读写”（repo / contents: write），然后把它和用户名填在下面。令牌只会保存在服务器上，不会再显示。',
      needed: '先填好令牌。',
    },
    github: {
      title: '选择仓库',
      body: '从你的 GitHub 账号和已安装的应用里选一个仓库，或直接写 owner/name。',
      needed: '先选好一个仓库。',
    },
    address: {
      title: '填写仓库地址和分支',
      body: '把仓库的地址粘贴到下面。SSH 地址长这样：git@host:owner/name.git；https 地址以 https:// 开头。分支留空就用仓库的默认分支。',
      needed: '先填好仓库地址。',
    },
    connect: {
      title: '连接并检查',
      body: '连接时 PetalBook 会先试着访问仓库，再开始第一次同步。如果失败，页面会说明原因，回到前面的步骤改一下就行。',
      action: '连接',
    },
  },
  // The administrators' GitHub App.
  github: {
    title: '设置 GitHub App',
    intro:
      '先试“自动创建”，让 GitHub 一步建好；也可以在 GitHub 上手动注册，再把它给的值填回来。已经有 App 的话，用“高级”直接填写。',
    auto: {
      title: '自动创建 App（最省事）',
      body: '下面填上组织名（不填就建在你自己的 GitHub 账号下），点“创建”后会跳到 GitHub 确认，确认后自动回到这里，所有值都已保存。做完这一步就不用往下了；想手动注册的话，点“下一步”。',
    },
    manual: {
      title: '手动：在 GitHub 上注册 App',
      body: '在 GitHub 的“Settings → Developer settings → GitHub Apps → New GitHub App”新建一个 App：可以安装在任何账号上，勾选“Request user authorization (OAuth) during installation”，权限给 Contents（读写）、Metadata（只读）、Administration（读写）。把下面的地址填进去：',
      open: '打开 GitHub 的新建 App 页面',
      callback: '回调地址（Callback URL）',
      webhook: 'Webhook 地址（Webhook URL）',
      signin: '登录回调地址',
      noPublic: '服务器还没有公开地址，先给它设置公开地址（--public-url）。',
    },
    keys: {
      title: '手动：生成密钥，记下各项',
      body: '注册好之后，在 App 的页面里：记下 App ID；点“Generate a private key”下载 .pem 文件；记下 Client ID，并生成一个 Client secret；如果开了 Webhook，也记下它的 secret。',
    },
    fill: {
      title: '把这些值填到这里',
      body: '填 App ID 和私钥（.pem 文件的全部内容），再填 Client ID 和 secret。密钥和 secret 加密保存，之后不会再显示。',
      needed: '先填好 App ID 和私钥。',
      action: '检查并保存',
    },
  },
  // A host with an OAuth application (GitLab, Gitea).
  forge: {
    title: '添加 Git 平台',
    intro:
      '按步骤来：先说明平台在哪，再到平台上注册一个 OAuth 应用，最后把它给的密钥填回来。熟悉的话用“高级”直接填写。',
    host: {
      title: '这个平台在哪',
      body: '选平台的类型，写上它的主机名（比如 gitlab.example.com）和一个短 id。id 只能用小写字母、数字和“-”，之后不能改，它会出现在回调地址里。',
      needed: '先填好主机名和 id。',
    },
    register: {
      title: '在平台上注册 OAuth 应用',
      body: '登录平台，打开“应用”设置页，新建一个应用：名称随意，把下面的地址填到“重定向 URI / Redirect URI”里；GitLab 勾选 api 权限，Gitea 不用选权限。建好后，页面会给出 Client ID 和 Secret。',
      open: '打开平台的应用设置页',
      callback: '重定向地址（Redirect URI）',
      noPublic: '服务器还没有公开地址，先给它设置公开地址（--public-url）。',
    },
    keys: {
      title: '把平台给的值填过来',
      body: '填 Client ID 和 Secret。Secret 加密保存，之后不会再显示。',
      needed: '先填好 Client ID 和 Secret。',
    },
    save: {
      title: '检查并保存',
      body: '保存时 PetalBook 会向平台确认这个应用能用。之后在卡片上可以随时“重新检查”。',
      action: '检查并保存',
    },
  },
  // A sign-in provider (single sign-on).
  sso: {
    title: '添加登录提供方',
    intro:
      '按步骤来：先起名字和类型，再到你的身份提供方注册 PetalBook，最后把它给的值填回来。熟悉的话用“高级”直接填写。',
    name: {
      title: '起名字，选类型',
      body: '名称显示在登录按钮上；短名（slug）会出现在回调地址里，只能用小写字母、数字和“-”，之后不能改。类型选 OpenID Connect（大多数身份提供方）或 SAML。',
      needed: '先填好短名和名称。',
    },
    oidc: {
      title: '在身份提供方注册 PetalBook（OpenID Connect）',
      body: '在身份提供方里新建一个 Web 应用（也叫 OIDC client），授权方式选“授权码”。把下面的重定向地址填进允许的 Redirect URI。建好后记下 Issuer（发行者地址）、Client ID 和 Client secret。',
      redirect: '重定向地址（Redirect URI）',
    },
    saml: {
      title: '在身份提供方注册 PetalBook（SAML）',
      body: '在身份提供方里新建一个 SAML 应用：把下面的值填进去，或者让它直接导入元数据地址。NameID 选邮箱或持久标识，不要选“瞬时”类型。建好后复制身份提供方自己的元数据地址。',
      acs: 'ACS 地址（Assertion Consumer Service）',
      entity: '服务提供方实体 ID（Entity ID）',
      metadata: '元数据地址',
    },
    github: {
      title: '在 GitHub 注册 OAuth 应用',
      body: '在 GitHub 的 Settings → Developer settings → OAuth Apps 里新建应用，把下面的地址填到 Authorization callback URL。建好后记下 Client ID 并生成 Client secret。用企业版 GitHub 的话，到它自己的地址去做。',
      redirect: '回调地址（Authorization callback URL）',
      open: '打开 GitHub 的 OAuth 应用页面',
    },
    oauth2: {
      title: '在身份提供方注册 PetalBook（OAuth 2.0）',
      body: '在提供方那里新建一个应用，把下面的回调地址填进去，记下 Client ID 和 secret，以及它的授权、令牌和用户信息三个接口地址。',
      redirect: '回调地址（Redirect URI）',
    },
    values: {
      title: '把身份提供方给的值填过来',
      body: '填下面这些。暂时填不全也可以先创建，之后再回来补。',
    },
    create: {
      title: '创建并测试',
      body: '创建后，在列表里这一行点“测试”，用一次真实的登录确认它能用；确认之前可以先保持关闭。',
      action: '添加',
    },
    template: {
      title: (name: string) => `添加 ${name} 登录`,
      register: (name: string) => `在 ${name} 注册 PetalBook`,
      registerBody: '到下面的页面新建一个应用（OAuth 客户端），把重定向地址填进去，建好后记下 Client ID 和 secret。',
      open: (name: string) => `打开 ${name} 的开发者页面`,
      values: '把它给的值填过来',
      valuesBody: '短名和名称可以保持原样；其余的都是那边给你的。',
    },
  },
  // An organization's SCIM provisioning.
  scim: {
    title: '连接身份提供方（SCIM）',
    intro: '让 Entra ID、Okta 这类身份提供方自动创建和移除组织里的成员。熟悉的话用“高级”直接设置。',
    enable: {
      title: '打开 SCIM',
      body: '先打开开关；关着的时候，身份提供方的请求会被拒绝。',
      needed: '先打开开关。',
    },
    token: {
      title: '做一个令牌',
      body: '令牌让身份提供方的这一条连接代表这个组织操作。起个名字（比如 Entra ID）再点“生成令牌”。令牌只在生成时显示一次，请马上复制。',
      needed: '先生成一个令牌。',
    },
    paste: {
      title: '把地址和令牌填到身份提供方里',
      body: '在身份提供方里新建“预配 / Provisioning”连接：Entra ID 里把地址填到“租户 URL”，Okta 里填到 SCIM 连接器基础 URL；令牌填到“密钥令牌 / Bearer token”。',
      base: 'SCIM 基础地址',
      token: '令牌',
      gone: '令牌已经看不到了。如果没复制，请回到上一步撤销它，再生成一个新的。',
    },
    test: {
      title: '确认它连上了',
      body: '在身份提供方里点它的“测试连接”或开始一次同步，然后回到这里点“测试连接”。',
      notYet: '身份提供方还没有来请求过。检查地址和令牌，再试一次。',
    },
  },
  // The server's outgoing mail.
  mail: {
    title: '设置发信邮箱（SMTP）',
    intro:
      '让 PetalBook 能发出邀请、重置密码等邮件。先到邮件服务商那里拿到 SMTP 信息，再填进来，保存后发一封测试邮件。熟悉的话用“高级”直接填写。',
    smtp: {
      title: '向邮件服务商要 SMTP 信息',
      body: '登录你的邮件服务（企业邮箱、Gmail、SendGrid、Mailgun、自己的邮件服务器都可以），在它的“SMTP / 第三方客户端”设置页找到：服务器地址、端口、加密方式（STARTTLS 通常是 587，TLS 通常是 465）、用户名、密码（很多服务要单独生成“应用专用密码”或 API 密钥），以及允许使用的发件地址。',
    },
    fill: {
      title: '填写这些信息',
      body: '把上一步拿到的信息填进下面的表单；打开“启用”后才会真正发信。填好后点页面底部出现的“保存”，保存之后才能继续。',
      needed: '先填写并保存。',
    },
    test: {
      title: '发一封测试邮件',
      body: '填一个你自己的邮箱地址，发一封测试邮件；收到了就说明设置好了。没收到的话，检查上面的信息，再试一次。',
    },
  },
  // The site's storage organization.
  siteStorage: {
    title: '设置站点存储（GitHub 组织）',
    intro:
      '让 PetalBook 把空间存在一个 GitHub 组织里。先在 GitHub 上建组织、装上站点的 GitHub 应用，再把安装编号填回来。',
    org: {
      title: '在 GitHub 上建一个组织',
      body: '专门建一个 GitHub 组织来放空间的仓库，不要用个人账号或别人正在用的组织。已经有现成的专用组织就直接下一步。',
      open: '打开 GitHub 新建组织页面',
    },
    install: {
      title: '把站点的 GitHub 应用装到这个组织',
      body: '打开站点的 GitHub 应用页面（在“连接”里配置过的那个），点“Install”，选这个组织，仓库范围选“所有仓库”。装好后，浏览器地址栏末尾的数字就是安装编号，例如 …/installations/12345678 里的 12345678，把它记下来。',
    },
    id: {
      title: '填安装编号',
      body: '填上一步记下的数字，然后确认。确认后可以在下面用“检查”按钮再验证一次。',
      action: '设为站点存储',
      needed: '先填安装编号（只有数字）。',
    },
  },
}
