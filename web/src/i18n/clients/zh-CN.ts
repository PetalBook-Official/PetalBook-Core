// 客户端的名称、请求编号，以及登录设备列表（docs/api.md，「Client information」）。

export const clientsZhCN = {
  app: (system: string) => `PetalBook for ${system}`,
  desktopApp: 'PetalBook 桌面版',
  browser: '浏览器',
  otherBrowser: '其他浏览器',
  unknown: '未知客户端',
  allApps: '全部应用',
  allBrowsers: '全部浏览器',
  request: {
    number: (n: string) => `请求编号 ${n}`,
    copy: '复制详情',
    copied: '详情已复制',
    copyFailed: '无法复制，请记下请求编号。',
    // 复制出去的每一行。
    fields: { number: '请求编号', time: '时间', client: '客户端', build: '界面版本', error: '错误' },
  },
  devices: {
    title: '已登录的设备',
    help: '这里列出正在使用你账号登录的应用和浏览器。每项只保存平台、应用版本、登录时间和最近使用时间。',
    current: '当前设备',
    unknown: '未知设备',
    signedIn: '登录于',
    lastUsed: '最近使用',
    end: '退出登录',
    endFor: (name: string) => `让「${name}」退出登录`,
    endTitle: (name: string) => `让「${name}」退出登录？`,
    endHelp: '这台设备需要重新登录才能继续使用。',
    endThisHelp: '这是你正在使用的设备，你将立即退出登录。',
    endOthers: '退出其他所有设备',
    endOthersTitle: '退出其他所有设备？',
    endOthersHelp: (n: number) => `其他 ${n} 台设备需要重新登录，当前设备保持登录。`,
    ended: '该设备已退出登录',
    endedOthers: (n: number) => `已让 ${n} 台设备退出登录`,
    failed: '无法读取已登录的设备',
    endFailed: '无法让该设备退出登录',
  },
}
