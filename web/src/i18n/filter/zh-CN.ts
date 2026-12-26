import type { FilterMessages } from '../filterTypes.ts'

export const filterZhCN: FilterMessages = {
  refused: {
    title: '无法公开此页面',
    open: '打开页面',
    sentence: (words) =>
      words ? `此内容无法公开，其中包含：${words}。请修改后重试。` : '此内容无法公开，请修改后重试。',
    contactLead: (words) =>
      words
        ? `此内容无法公开，其中包含：${words}。请修改后重试；如认为判断有误，请联系 `
        : '此内容无法公开。请修改后重试；如认为判断有误，请联系 ',
    contactTail: '。',
    join: '、',
    fields: { title: '标题', slug: '地址', folder: '文件夹', body: '正文' },
    place: (field) => `${field}：`,
    marked: '不允许的词语：',
  },
  withheld: {
    title: '未公开显示',
    help: '这些页面的最新版本包含不允许的词语。不会用较早的版本代替显示。',
    contains: (words) => `包含：${words}`,
    atPage: (words) => `当前未公开显示。最新版本包含：${words}。`,
    publicTitle: (words) => `此标题未显示，其中包含：${words}。当前以公开名称代替。`,
    checkAgain: '重新检查',
    stop: '取消公开',
    shown: '页面已重新公开显示。',
    checkFailed: '无法检查此页面',
    actions: (page) => `对「${page}」的操作`,
    search: '搜索页面',
    none: '没有匹配的页面。',
    viewAll: (n) => `查看全部 ${n} 个`,
    more: (n) => `另有 ${n} 个页面未在此列出。`,
  },
  words: {
    tab: '词语过滤',
    mode: {
      refuse: '含有拒绝词的文字无法公开。',
      flag: '含有词表中词语的文字照常公开，同时新开一条举报。',
      off: '词语过滤已关闭，不检查任何文字。',
    },
    setting: '更改设置',
    builtin: (n) => `内置词表包含 ${n} 个词语。`,
    site: (n) => `全站的 ${n} 个词语在此同样生效。`,
    lists: '词表',
    list: { refuse: '拒绝公开', flag: '公开并举报', allow: '始终允许' },
    help: {
      refuse: '含有这些词语的文字无法公开。',
      flag: '含有这些词语的文字照常公开，同时新开一条举报。',
      allow: '位于这些词语内部的匹配不计入。',
    },
    counted: (label, n) => `${label} ${n}`,
    empty: '此词表中还没有词语。',
    search: '搜索词语',
    none: '没有匹配的词语。',
    viewAll: (n) => `查看全部 ${n} 个`,
    actions: (word) => `对「${word}」的操作`,
    moveTo: (list) => `移到「${list}」`,
    remove: '移除',
    removed: (word) => `已移除「${word}」`,
    moved: (word, list) => `已将「${word}」移到「${list}」`,
    undo: '撤销',
    loadFailed: '无法加载词语',
    changeFailed: '无法更改词表',
    add: '添加词语',
    addTitle: '添加词语',
    addHelp: '每行一个词语或短语。',
    listLabel: '词表',
    wordsLabel: '词语',
    typed: (n) => `${n} 个词语`,
    submit: '添加',
    cancel: '取消',
    added: (n, moved, present) =>
      [`已添加 ${n} 个词语`, moved > 0 ? `${moved} 个从其他词表移入` : '', present > 0 ? `${present} 个原已存在` : '']
        .filter(Boolean)
        .join('，'),
    skipped: (n) => `${n} 个词语未添加：`,
    reason: { short: '太短', long: '太长', characters: '没有文字或数字' },
    tooMany: (n) => `一次最多添加 ${n} 个词语。`,
    reporter: '词语过滤器',
  },
}
