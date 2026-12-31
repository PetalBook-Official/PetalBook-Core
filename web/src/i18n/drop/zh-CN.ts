// 中转站（docs/api.md，“Drop area”）：自己的几台设备之间临时放东西的地方。

export const dropZhCN = {
  nav: '中转站',
  shortcut: 'Alt+Shift+D',
  title: '中转站',
  description:
    '在你自己的设备之间临时存放一段文字、一个链接或一个文件，再在另一台设备上取出。仅你本人可见，不会进入任何空间。',
  add: {
    label: '放进中转站',
    placeholder: '在此输入或粘贴文字、链接；也可以直接粘贴图片，或把文件拖入',
    button: '放入',
    files: '选择文件',
    cancel: (name: string) => `取消上传 ${name}`,
    cancelTitle: '取消上传',
    processing: '处理中…',
    sending: (name: string) => `正在上传 ${name}…`,
    added: '已放入中转站',
    dropHere: '松开鼠标，将文件放入中转站',
    needText: '请先输入内容。',
  },
  list: {
    label: '中转站中的项目',
    empty: '中转站为空。粘贴文字或图片，或拖入文件，内容将同步到你的其他设备。',
    more: '显示更多',
    loading: '正在读取…',
    failed: '无法读取中转站。',
    retry: '重试',
  },
  item: {
    text: '文字',
    link: '链接',
    file: '文件',
    image: '图片',
    showMore: '展开',
    showLess: '收起',
    copy: '复制',
    copied: '已复制',
    copyFailed: (keys: string) => `无法自动复制：文字已选中，请按 ${keys}。`,
    download: '下载',
    pin: '置顶',
    unpin: '取消置顶',
    pinned: '已置顶',
    toInbox: '移至收件箱',
    movedToInbox: '已移至收件箱',
    openPage: '打开',
    delete: '删除',
    deleteSure: '确定删除？',
    deleted: '已删除',
    openLink: '打开链接',
    expires: (when: string) => `将于 ${when} 删除`,
    keeps: '不会被自动删除',
    size: (n: string) => n,
    when: (when: string) => when,
  },
  usage: {
    label: '已用空间',
    of: (used: string, max: string) => `${used} / ${max}`,
    count: (n: number, max: number) => `${n} / ${max} 项`,
  },
  expiry: {
    label: '自动删除',
    hint: '到期的项目将被永久删除，不经过回收站；置顶的项目除外。已有的项目也按新的时间计算。',
    d1: '1 天后',
    d7: '7 天后',
    d30: '30 天后',
    never: '不自动删除',
    saved: '已保存',
    confirmTitle: '立即删除这些项目？',
    confirmBody: (n: number, more: boolean) =>
      more && n === 0
        ? '缩短后，超过期限的项目将立即被永久删除；列表尚未全部加载，可能有超过该期限的项目。'
        : more
          ? `缩短后，将立即永久删除至少 ${n} 项；列表尚未全部加载，超过期限的项目可能更多。`
          : `缩短后，将立即永久删除 ${n} 项。`,
    confirmAction: '删除并修改',
    cancel: '取消',
  },
  stream: {
    offline: '无法实时同步，正在定期刷新。',
  },
  tooLarge: (name: string, size: string, limit: string) => `「${name}」（${size}）超过单个文件的上限 ${limit}。`,
}
