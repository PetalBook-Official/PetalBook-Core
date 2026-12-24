export const setupZhCN = {
  // Connecting an account on a platform (GitHub, GitLab, Gitea): the person's own.
  connect: {
    title: (name: string) => `连接你的 ${name} 账号`,
    intro: '按步骤连接。如果已安装应用，可使用「高级」直接授权。',
    ready: {
      title: (name: string) => `先在 ${name} 上登录`,
      body: (name: string) => `请使用要连接的账号登录 ${name}。组织中的仓库需要组织所有者同意。`,
      open: (name: string) => `打开 ${name}`,
    },
    app: {
      title: '在 GitHub 上安装并授权',
      body: '点击下一步的按钮后将打开 GitHub 的应用页面：选择「安装」，再选择允许 PetalBook 使用的仓库（全部或部分）。安装的同时即完成授权。',
      install: (app: string) => `查看 ${app} 的安装页面`,
    },
    allow: {
      title: (name: string) => `允许 PetalBook 使用你的 ${name} 账号`,
      body: (name: string) => `点击「连接」将跳转到 ${name} 请你确认。确认后会自动返回此处，账号即连接完成。`,
    },
    back: {
      title: '返回此处',
      body: '连接完成后，此页会显示你的账号，空间即可同步到它的仓库。之后可随时在此处断开。',
    },
  },
  // Installing the GitHub App on an organization.
  org: {
    title: '将 GitHub App 安装到组织的账号上',
    intro: '组织的 GitHub 账号需要由它的所有者同意。按步骤操作，或使用「高级」直接填写组织名称。',
    owner: {
      title: '确认你能安装',
      body: '只有 GitHub 组织的所有者可以安装应用。如果你不是所有者，GitHub 会将申请发送给所有者，待其同意后，此处才会显示该组织。',
      open: '打开 GitHub 的组织列表',
    },
    name: {
      title: '填写组织的名称',
      body: '填写 GitHub 地址中的名称，例如 github.com/acme 对应 acme。',
      needed: '请先填写组织名称。',
    },
    go: {
      title: '在 GitHub 上安装',
      body: '点击「安装」后将打开 GitHub：选择这个组织，再选择 PetalBook 可以使用的仓库，然后确认。完成后会自动返回此处。',
    },
  },
  // A space's remote repository (the sync settings of a space).
  remote: {
    title: '设置空间的远程仓库',
    intro: '让这个空间的文件同步到一个 Git 仓库。按步骤操作；如果已有地址和凭据，可使用「高级」直接填写。',
    repo: {
      title: '准备一个空仓库',
      body: '在你的 Git 平台（GitHub、GitLab、Gitea 或自建服务器）上新建一个仓库，用于存放这个空间的文件。仓库可以为空，也可以已有内容。',
      github: '在 GitHub 上新建仓库',
    },
    way: {
      title: '选择 PetalBook 的登录方式',
      body: '推荐使用 SSH 密钥（仅授权这一个仓库）；也可以使用访问令牌，或使用已连接的 GitHub 账号。',
    },
    key: {
      title: '将公钥添加到仓库',
      body: '在仓库的设置中添加一个「部署密钥」（Deploy key），粘贴下方的公钥，并勾选「允许写入」。',
      copy: '公钥',
      make: '请先生成一个密钥。',
    },
    token: {
      title: '创建访问令牌',
      body: '在你的平台上创建一个仅能读写这个仓库的访问令牌，权限选择「内容读写」（repo / contents: write），然后将它和用户名填写在下方。',
      needed: '请先填写令牌。',
    },
    github: {
      title: '选择仓库',
      body: '从你的 GitHub 账号和已安装的应用中选择一个仓库，或直接填写 owner/name。',
      needed: '请先选择一个仓库。',
    },
    address: {
      title: '填写仓库地址和分支',
      body: '将仓库地址粘贴到下方。SSH 地址格式为 git@host:owner/name.git；https 地址以 https:// 开头。分支留空则使用仓库的默认分支。',
      needed: '请先填写仓库地址。',
    },
    connect: {
      title: '连接并检查',
      body: '连接时 PetalBook 会先尝试访问仓库，再开始首次同步。如果失败，页面会说明原因；请返回前面的步骤修改。',
      action: '连接',
    },
  },
  // The administrators' GitHub App.
  github: {
    title: '设置 GitHub App',
    intro:
      '建议先使用「自动创建」，由 GitHub 一步创建；也可以在 GitHub 上手动注册，再将它提供的值填回此处。如果已有 App，可使用「高级」直接填写。',
    auto: {
      title: '自动创建 App（推荐）',
      body: '在下方填写组织名称（不填则创建在你自己的 GitHub 账号下），点击「创建」后将跳转到 GitHub 确认；确认后自动返回此处，所有值均已保存。完成这一步即可，无需继续后面的步骤；如需手动注册，请点击「下一步」。',
    },
    manual: {
      title: '手动：在 GitHub 上注册 App',
      body: '在 GitHub 的「Settings → Developer settings → GitHub Apps → New GitHub App」中新建一个 App：允许安装在任何账号上，勾选「Request user authorization (OAuth) during installation」，权限设为 Contents（读写）、Metadata（只读）、Repository creation（读写）。只有需要由服务器删除站点存储组织中的仓库时，才添加 Administration（读写）。并填入下方的地址：',
      open: '打开 GitHub 的新建 App 页面',
      callback: '回调地址（Callback URL）',
      webhook: 'Webhook 地址（Webhook URL）',
      signin: '登录回调地址',
      noPublic: '服务器尚无公开地址，请先设置公开地址（--public-url）。',
    },
    keys: {
      title: '手动：生成密钥并记录各项',
      body: '注册完成后，在 App 的页面中：记录 App ID；点击「Generate a private key」下载 .pem 文件；记录 Client ID，并生成一个 Client secret；如果启用了 Webhook，也记录它的 secret。',
    },
    fill: {
      title: '将这些值填写到此处',
      body: '填写 App ID 和私钥（.pem 文件的全部内容），再填写 Client ID 和 secret。密钥和 secret 加密保存，保存后不再显示。',
      needed: '请先填写 App ID 和私钥。',
      action: '检查并保存',
    },
  },
  // A host with an OAuth application (GitLab, Gitea).
  forge: {
    title: '添加 Git 平台',
    intro:
      '按步骤操作：先说明平台的位置，再到平台上注册一个 OAuth 应用，最后将它提供的密钥填回此处。如果熟悉流程，可使用「高级」直接填写。',
    host: {
      title: '平台的位置',
      body: '选择平台的类型，填写它的主机名（例如 gitlab.example.com）和一个简短的 id。id 只能使用小写字母、数字和「-」，保存后不能修改，它会出现在回调地址中。',
      needed: '请先填写主机名和 id。',
    },
    register: {
      title: '在平台上注册 OAuth 应用',
      body: '登录平台，打开「应用」设置页，新建一个应用：名称任意，将下方的地址填入「重定向 URI / Redirect URI」；GitLab 需勾选 api 权限，Gitea 无需选择权限。创建完成后，页面会显示 Client ID 和 Secret。',
      open: '打开平台的应用设置页',
      callback: '重定向地址（Redirect URI）',
      noPublic: '服务器尚无公开地址，请先设置公开地址（--public-url）。',
    },
    keys: {
      title: '填写平台提供的值',
      body: '填写 Client ID 和 Secret。Secret 加密保存，保存后不再显示。',
      needed: '请先填写 Client ID 和 Secret。',
    },
    save: {
      title: '检查并保存',
      body: '保存时 PetalBook 会向平台确认这个应用可用。之后可随时在卡片上点击「重新检查」。',
      action: '检查并保存',
    },
  },
  // A sign-in provider (single sign-on).
  sso: {
    title: '添加登录提供方',
    intro:
      '按步骤操作：先填写名称和类型，再到你的身份提供方注册 PetalBook，最后将它提供的值填回此处。如果熟悉流程，可使用「高级」直接填写。',
    name: {
      title: '填写名称并选择类型',
      body: '名称显示在登录按钮上；短名（slug）会出现在回调地址中，只能使用小写字母、数字和「-」，保存后不能修改。类型选择 OpenID Connect（大多数身份提供方）或 SAML。',
      needed: '请先填写短名和名称。',
    },
    oidc: {
      title: '在身份提供方注册 PetalBook（OpenID Connect）',
      body: '在身份提供方中新建一个 Web 应用（也称 OIDC client），授权方式选择「授权码」。将下方的重定向地址填入允许的 Redirect URI。创建完成后，记录 Issuer（发行者地址）、Client ID 和 Client secret。',
      redirect: '重定向地址（Redirect URI）',
    },
    saml: {
      title: '在身份提供方注册 PetalBook（SAML）',
      body: '在身份提供方中新建一个 SAML 应用：填入下方的值，或让它直接导入元数据地址。NameID 选择邮箱或持久标识，不要选择「瞬时」类型。创建完成后，复制身份提供方自己的元数据地址。',
      acs: 'ACS 地址（Assertion Consumer Service）',
      entity: '服务提供方实体 ID（Entity ID）',
      metadata: '元数据地址',
    },
    github: {
      title: '在 GitHub 注册 OAuth 应用',
      body: '在 GitHub 的 Settings → Developer settings → OAuth Apps 中新建应用，将下方的地址填入 Authorization callback URL。创建完成后，记录 Client ID 并生成 Client secret。如果使用 GitHub 企业版，请在它自己的地址上执行这些操作。',
      redirect: '回调地址（Authorization callback URL）',
      open: '打开 GitHub 的 OAuth 应用页面',
    },
    oauth2: {
      title: '在身份提供方注册 PetalBook（OAuth 2.0）',
      body: '在提供方处新建一个应用，填入下方的回调地址，记录 Client ID 和 secret，以及它的授权、令牌和用户信息三个接口地址。',
      redirect: '回调地址（Redirect URI）',
    },
    values: {
      title: '填写身份提供方提供的值',
      body: '填写下方各项。如果暂时无法填全，也可以先创建，之后再补充。',
    },
    create: {
      title: '创建并测试',
      body: '创建后，在列表中该行点击「测试」，通过一次真实的登录确认它可用；确认之前可保持关闭。',
      action: '添加',
    },
    template: {
      title: (name: string) => `添加 ${name} 登录`,
      register: (name: string) => `在 ${name} 注册 PetalBook`,
      registerBody: '在下方页面新建一个应用（OAuth 客户端），填入重定向地址，创建完成后记录 Client ID 和 secret。',
      open: (name: string) => `打开 ${name} 的开发者页面`,
      values: '填写它提供的值',
      valuesBody: '短名和名称可保持默认；其余各项均由对方提供。',
    },
  },
  // An organization's SCIM provisioning.
  scim: {
    title: '连接身份提供方（SCIM）',
    intro: '让 Entra ID、Okta 等身份提供方自动创建和移除组织中的成员。如果熟悉流程，可使用「高级」直接设置。',
    enable: {
      title: '打开 SCIM',
      body: '先打开开关；开关关闭时，身份提供方的请求会被拒绝。',
      needed: '请先打开开关。',
    },
    token: {
      title: '创建令牌',
      body: '令牌使身份提供方的这条连接可以代表这个组织操作。填写一个名称（例如 Entra ID），再点击「生成令牌」。令牌只在生成时显示一次，请立即复制。',
      needed: '请先生成一个令牌。',
    },
    paste: {
      title: '将地址和令牌填入身份提供方',
      body: '在身份提供方中新建「预配 / Provisioning」连接：在 Entra ID 中将地址填入「租户 URL」，在 Okta 中填入 SCIM 连接器基础 URL；令牌填入「密钥令牌 / Bearer token」。',
      base: 'SCIM 基础地址',
      token: '令牌',
      gone: '令牌已不再显示。如果未复制，请返回上一步撤销它，再生成一个新的令牌。',
    },
    test: {
      title: '确认连接成功',
      body: '在身份提供方中点击「测试连接」或开始一次同步，然后返回此处点击「测试连接」。',
      notYet: '身份提供方尚未发来请求。请检查地址和令牌，然后重试。',
    },
  },
  // The server's outgoing mail.
  mail: {
    title: '设置发信邮箱（SMTP）',
    intro:
      '让 PetalBook 能发送邀请、重置密码等邮件。先向邮件服务商获取 SMTP 信息，再填写到此处，保存后发送一封测试邮件。如果熟悉流程，可使用「高级」直接填写。',
    smtp: {
      title: '获取邮件服务商的 SMTP 信息',
      body: '登录你的邮件服务（企业邮箱、Gmail、SendGrid、Mailgun 或自建邮件服务器均可），在它的「SMTP / 第三方客户端」设置页找到：服务器地址、端口、加密方式（STARTTLS 通常为 587，TLS 通常为 465）、用户名、密码（许多服务需要单独生成「应用专用密码」或 API 密钥），以及允许使用的发件地址。',
    },
    fill: {
      title: '填写这些信息',
      body: '将上一步获取的信息填入下方表单；打开「启用」后才会实际发送邮件。填写完成后点击页面底部的「保存」，保存后才能继续。',
      needed: '请先填写并保存。',
    },
    test: {
      title: '发一封测试邮件',
      body: '填写你自己的邮箱地址，发送一封测试邮件；收到邮件即说明设置成功。如果未收到，请检查上方的信息，然后重试。',
    },
  },
  // The site's storage organization.
  siteStorage: {
    title: '设置站点存储（GitHub 组织）',
    intro:
      '让 PetalBook 将空间存储在一个 GitHub 组织中。先在 GitHub 上创建组织并安装站点的 GitHub 应用，再将安装编号填回此处。',
    org: {
      title: '在 GitHub 上创建一个组织',
      body: '专门创建一个 GitHub 组织来存放空间的仓库，不要使用个人账号或他人正在使用的组织。如果已有专用组织，直接进入下一步。',
      open: '打开 GitHub 新建组织页面',
    },
    install: {
      title: '将站点的 GitHub 应用安装到这个组织',
      body: '打开站点的 GitHub 应用页面（在「连接」中配置的那个），点击「Install」，选择这个组织，仓库范围选择「所有仓库」。安装完成后，所在页面网址末尾的数字即为安装编号，例如 …/installations/12345678 中的 12345678，请记录下来。',
    },
    id: {
      title: '填写安装编号',
      body: '填写上一步记录的数字，然后确认。确认后可在下方使用「检查」按钮再次验证。',
      action: '设为站点存储',
      needed: '请先填写安装编号（仅数字）。',
    },
  },
}
