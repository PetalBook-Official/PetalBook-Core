// 组织自己的地址（docs/api.md，“组织自己的地址”）：站点给的地址、自己的域名、指向服务器的 CNAME、证明用的 TXT 记录。

export const hostsZhCN = {
  tab: '访问地址',
  title: '访问地址',
  help: '组织可以有自己的访问地址：站点按组织给的地址，或者你们自己的域名。把域名指向服务器，再发布一条 DNS 记录证明它归你们管理。验证通过之前，这个地址不起作用。',
  loadFailed: '无法读取这个组织的访问地址',
  slug: {
    badge: '由站点提供',
    help: '站点给每个组织的地址，不能在这里修改。',
  },
  own: '自己的域名',
  empty: '还没有添加自己的域名。',
  add: {
    label: '域名',
    placeholder: 'docs.example.com',
    submit: '添加',
    adding: '正在添加…',
    added: (host: string) => `已添加 ${host}。请先按下面的说明设置 DNS，再点“立即检查”。`,
    full: (max: number) => `一个组织最多有 ${max} 个自己的域名。要添加新的，请先删除一个。`,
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
    txt: '再发布一条 TXT 记录，证明这个域名归你们管理：',
    txtName: '名称',
    txtValue: '内容',
    shownOnce: '验证码只在这里显示这一次，之后不会再显示。请现在就复制。',
    notShown: '验证码只在添加时显示一次，现在不再显示。记录的名称是：',
    lostCode: '如果丢了验证码，或者它已过期，请删除这个域名后重新添加。',
    valid: (when: string) => `验证码有效至 ${when}`,
    expired: '验证码已过期。请删除这个域名后重新添加，以获得新的验证码。',
  },
  check: {
    tooSoon: '刚刚检查过，请稍后再试。',
    verified: (host: string) => `${host} 已验证。`,
  },
  remove: {
    label: (host: string) => `删除 ${host}`,
    action: '删除',
    title: (host: string) => `删除 ${host}？`,
    body: '这个地址和它的检查记录会被删除。以后要再用，需要重新添加并验证。',
    verifiedBody: '这个域名已经验证：删除后它会立刻停止工作，在这个地址上登录和打开的人会到不了这个组织。',
    done: (host: string) => `已删除 ${host}`,
  },
  failed: '没有成功',
}
