export const setupZhCN = {
  // Connecting an account on a platform (GitHub, GitLab, Gitea): the person's own.
  connect: {
    title: (name: string) => `连接你的 ${name} 账号`,
    intro: '按步骤连接。已经装好应用的话，可以用右上角的“高级”直接授权。',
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
  // Installing the GitHub App on an organisation.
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
}
