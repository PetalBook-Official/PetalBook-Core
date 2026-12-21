// 组织自己的地址（docs/api.md，“组织自己的地址”）：站点给的地址、自己的域名、指向服务器的 CNAME、证明用的 TXT 记录。

export const hostsZhCN = {
  tab: '访问地址',
  title: '访问地址',
  help: '组织可以有自己的访问地址：站点分配的地址，或组织自己的域名。将域名指向服务器，再发布一条 DNS 记录以证明该域名归组织管理。验证通过之前，该地址不会生效。',
  loadFailed: '无法读取这个组织的访问地址',
  slug: {
    badge: '由站点提供',
    help: '站点为每个组织分配的地址，不能在此修改。',
  },
  own: '自己的域名',
  empty: '尚未添加自己的域名。',
  add: {
    label: '域名',
    placeholder: 'docs.example.com',
    submit: '添加',
    adding: '正在添加…',
    added: (host: string) => `已添加 ${host}。请先按下方说明设置 DNS，再点击「立即检查」。`,
    full: (max: number) => `每个组织最多可有 ${max} 个自己的域名。要添加新的域名，请先删除一个。`,
  },
  states: {
    unverified: '未验证',
    verified: '已验证',
    missing: (since: string) => `记录缺失，自 ${since}`,
  },
  open: (host: string) => `打开 ${host}`,
  dns: {
    title: '设置 DNS',
    cname: (host: string, target: string) => `先让 ${host} 指向服务器：添加一条 CNAME 记录，值为 ${target}。`,
    cnameNone: (host: string) => `先让 ${host} 指向服务器（CNAME 或 A 记录，地址请向服务器的运营者询问）。`,
    txt: '再发布一条 TXT 记录，证明该域名归组织管理：',
    txtName: '名称',
    txtValue: '内容',
    shownOnce: '验证码只在此处显示一次，之后不会再显示。请立即复制。',
    notShown: '验证码只在添加时显示一次，现在不再显示。记录的名称是：',
    lostCode: '如果验证码丢失或已过期，请删除该域名后重新添加。',
    valid: (when: string) => `验证码有效至 ${when}`,
    expired: '验证码已过期。请删除该域名后重新添加，以获得新的验证码。',
  },
  check: {
    tooSoon: '刚刚检查过，请稍后重试。',
    verified: (host: string) => `${host} 已验证。`,
  },
  remove: {
    label: (host: string) => `删除 ${host}`,
    action: '删除',
    title: (host: string) => `删除 ${host}？`,
    body: '该地址及其检查记录将被删除。以后如需使用，须重新添加并验证。',
    verifiedBody: '该域名已验证：删除后将立即停止工作，通过该地址登录和访问的用户将无法进入此组织。',
    done: (host: string) => `已删除 ${host}`,
  },
  failed: '操作未成功',
}
