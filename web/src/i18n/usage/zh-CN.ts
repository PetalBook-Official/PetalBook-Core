// 配额和用量的文字（里程碑 3.3 第三部分）：账号里的「用量」页、管理后台的「用量」页、用户行上的每人上限、租户里的用量和总额。

export const usageZhCN = {
  quotas: { spaces: '空间', bytes: '磁盘', pages: '页面', people: '人数' },
  noLimit: '不限',
  neverMeasured: '还没有测量过',
  measuredAt: (when: string) => `最近一次测量：${when}`,
  measuredHelp: '磁盘和页数由服务器在后台一个空间一个空间地测，所以会比实际慢一点；空间数是实时的。',
  account: {
    title: '用量',
    help: '你拥有的空间、占用的磁盘和页面数，和你的上限。空间算在它的第一个所有者头上，成员、编辑和只读的人不占。',
    loadFailed: '读不出你的用量',
    used: (used: string, limit: string) => `${used} / ${limit}`,
    of: (used: string) => `已用 ${used}`,
    barLabel: (what: string, used: string, limit: string) => `${what}：${used}，上限 ${limit}`,
    createRefused: (limit: number) =>
      `空间数已经到了上限（${limit} 个），不能再建新的。可以删掉不用的空间，或者请管理员调高上限。`,
    overHelp:
      '超出磁盘或页数的上限后，计入它的空间会变成只读：能阅读、能删除，但不能保存或添加；你和管理员都会收到提醒。',
    assets: (n: string) => `其中附件 ${n}`,
    spacesHelp: '到了上限就不能再建新空间。',
    notices: {
      title: '提醒',
      person: (what: string, used: string, limit: string) =>
        `你的${what}用了 ${used}，超过了你的上限 ${limit}。计入它的空间现在是只读的：请删除不需要的空间，或者和管理员说一声。`,
      tenant: (what: string, used: string, limit: string) =>
        `你所在的租户的${what}用了 ${used}，超过了租户的总额 ${limit}。租户的空间现在是只读的，管理员已经看得到。`,
    },
  },
  readOnly: {
    // The bar at the top of a space that is read only over a quota.
    title: (quota: string, scope: string) =>
      `这个空间现在是只读的：${scope === 'tenant' ? '你所在的组织' : '它所属的人（第一位所有者）'}的${quota === 'bytes' ? '磁盘' : '页数'}超出了上限`,
    body: (used: string, limit: string) =>
      `已用 ${used}，上限 ${limit}。可以阅读，也可以删除页面、文件夹和标签，但不能保存或添加；正在写的草稿保留着。`,
    ways: '可以怎么办',
    free: (quota: string) =>
      quota === 'bytes'
        ? '删除不再需要的空间：它占的磁盘立刻归还。删除页面不会减少磁盘（历史保留），附件和页面的数字在下一次测量后更新。'
        : '删除不再需要的页面或空间：页数在下一次测量后更新（几小时内）。',
    own: '把空间或它的附件移到你自己的存储：存在那里的不计入。',
    ownLink: '同步设置',
    ask: '请管理员调高上限。',
    draftKept: '这个空间是只读的：你写的内容作为草稿保存着，不能保存为版本。',
    draft: '只读：存为草稿',
    draftTitle: '空间超出了上限：写的内容仍会作为草稿保存，但不能存成版本。',
    refused: '只读：已存为草稿，不能保存为版本',
  },
  admin: {
    title: '用量',
    help: '每个人和每个租户用了多少。数字来自后台的测量，读它们不会去数文件。',
    loadFailed: '读不出用量',
    tenants: '租户',
    people: '每个人',
    peopleHelp: '按磁盘从多到少排。点一个人的名字旁边的「编辑上限」可以改他自己的上限。',
    tenantFilter: '租户',
    allTenants: '所有租户',
    overOnly: '只看超出上限的',
    nearOnly: '超出或接近上限的',
    noneNear: '没有人超出或接近上限。',
    empty: '这里还没有人。',
    noneOver: '没有人超出上限。',
    more: '再看一些',
    loading: '正在读取…',
    over: '超出',
    overFor: (what: string) => `超出：${what}`,
    spaces: (n: number) => `${n} 个空间`,
    pages: (n: number) => `${n} 页`,
    limit: (v: string) => `上限 ${v}`,
    tenantTotals: '总额',
    tenantPeople: (n: number) => `${n} 人`,
    tenantLine: (spaces: number, bytes: string, pages: number) => `${spaces} 个空间 · ${bytes} · ${pages} 页`,
    editLimits: '编辑上限',
    editLimitsFor: (name: string) => `编辑 ${name} 的上限`,
  },
  own: {
    title: '这个人自己的上限',
    help: '留空就跟随租户和全站的设置；填了就只对这个人生效。超过租户的数值只有全站管理员能设。空间数填 0 是不限。',
    spaces: '空间数',
    bytes: '磁盘（字节）',
    bytesGb: '磁盘（GB）',
    pages: '页面数',
    follow: '跟随租户和全站',
    save: '保存上限',
    saving: '正在保存…',
    saved: '已保存',
    invalid: '请填整数，或者留空',
    forbidden: '只有全站管理员能给一个人超过租户允许的上限。',
    locked: '这一项被上层锁定了，这一层不能改。',
    restricted: '超过了上层允许的范围。',
    failed: '没能保存',
  },
  tenant: {
    usageTitle: '用量',
    usageHelp: '租户里所有人合起来用了多少。',
    over: (list: string) => `超出：${list}`,
  },
  export: {
    title: '导出用量',
    help: '每天每一类用量一行：人数、空间数、磁盘、置顶占用的磁盘、API 与 MCP 请求数、邮件和对外调用。日期按 UTC 计，一次最多 366 天。总量每小时更新一次，计数每分钟写入一次。',
    from: '从',
    to: '到',
    format: '格式',
    csv: 'CSV',
    jsonl: 'JSON Lines',
    download: '下载',
    badRange: '请选择从起始日到结束日，一共不超过 366 天。',
  },
  invite: {
    prefilled: '管理员替你填好了下面的内容，可以改。',
    email: (address: string) => `账号的邮箱：${address}（还没验证）`,
  },
}
