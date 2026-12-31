// 与服务器的连接：无法连接的原因，以及没有收到回应的请求（docs/design/connection.md）。

export const connectionZhCN = {
  // 无法连接。原因只取自最近一次探测；浏览器不说明原因时不做猜测。
  reach: {
    // 仅当系统报告没有网络时使用。
    offline: {
      title: '当前没有网络连接',
      body: '请检查网络。应用会继续尝试连接。',
    },
    none: {
      title: '无法连接 PetalBook',
      body: '请检查网络、VPN 或代理设置。应用会继续尝试连接。',
    },
    network: {
      title: '无法通过此网络连接 PetalBook',
      body: '此网络可能需要先登录，或拦截了连接。请完成网络登录，或更换网络。',
    },
    server: {
      title: 'PetalBook 暂时不可用',
      body: '应用会继续尝试连接。',
    },
  },
  // 没有网络或无法连接时，替换上面那句话：尚未读取的页面内，以及整屏。
  notKept: '这一页还没有保存到此设备。网络恢复后会自动打开。',
  screen: '请检查网络连接。网络恢复后会自动打开。',
  // 窗口底部的提示。
  label: {
    away: '未连接',
    unstable: '网络连接不稳定。',
    slow: '网络较慢',
    loading: '加载时间比平时长。',
  },
  // 窗口顶部的提示条：未连接。
  bar: {
    region: '连接状态',
    // 原因只取自最近一次探测；没有回应时浏览器不说明原因，只写“未连接”。
    reason: {
      offline: '设备当前没有网络',
      network: '此网络可能需要先登录',
      server: 'PetalBook 暂时不可用',
    },
    // 仅当此设备上的内容都会自动发送时使用；brief 用于窄窗口，short 用于上方另有提示条时的一行。
    kept: '已写的内容保存在此设备上，恢复连接后会自动发送。',
    keptBrief: '已写的内容保存在此设备上，恢复连接后会自动发送。',
    keptShort: '内容保存在此设备上',
    // 替换“未连接”，后面的话不变。
    trying: '正在重试',
    still: '仍未连接',
    back: '已恢复连接',
  },
  // 页面内的提示，状态已由顶部的提示条说明时使用：只说明这一处，以及之后会怎样。
  under: {
    page: { title: '暂时打不开这一页', body: '恢复连接后会自动打开。' },
    part: { title: '暂时无法加载', body: '应用会继续尝试连接。' },
  },
  // App 在读取到最新内容之前，先显示此设备上保存的页面，只能阅读。
  kept: {
    at: (when: string) => `这是此设备上 ${when} 的版本。`,
    asking: '正在更新…',
    later: '恢复连接后可以编辑。',
  },
  // 服务器不再支持此版本的应用（lib/appTooOld）：顶部提示条，以及设备上保存的页面。
  old: {
    title: '应用版本过旧，请更新应用',
    kept: '已写的内容保存在此设备上，更新后会自动发送。',
    // With the title and a button it has two lines of 320 px.
    keptBrief: '内容保存在此设备上，更新后发送。',
    keptShort: '内容保存在此设备上',
    later: '更新应用后可以编辑。',
    // Opens the app's page in its store.
    update: '更新',
    updateFailed: '无法打开应用商店。请在应用商店中更新此应用。',
    // Only the interface in the app is too old: the app gets it by itself, and uses it from its next start.
    interface: { title: '当前版本过旧，请重启应用以更新', later: '重启应用后可以编辑。' },
  },
  // A newer version made the page that is open (lib/newerPage). With a button it has two lines of 320 px, `short` one.
  newer: {
    update: '此页面由较新版本的应用创建，当前版本只能查看。请更新应用后编辑。',
    updateBrief: '由较新版本创建，更新后可编辑。',
    view: '此页面由较新版本的 PetalBook 创建，当前版本只能查看，不能修改。',
    short: '此页面只能查看',
    // 其上有尚未保存的文字，可以复制。
    kept: '此页面由较新版本创建，当前版本只能查看。你尚未保存的文字已保留。',
    keptBrief: '由较新版本创建，文字已保留。',
    keptShort: '未保存的文字已保留',
    copy: '复制',
    copied: '已复制',
    copyFailed: '无法复制。',
  },
  tryAgain: '重试',
  // Starts what of the app has stopped.
  restart: '重新启动',
  // 标题与其后的一句，连成一段。
  whole: (title: string, body: string) => `${title}。${body}`,
  part: '此部分无法加载。',
  // 要打开的页面尚未读取而又无法连接：停留在原页面，并如此说明；恢复连接后可以打开。
  unread: {
    title: '未连接，暂时打不开这一页',
    kept: '已写的内容保存在此设备上。',
    asking: '正在等待服务器回应…',
    back: '已恢复连接',
    open: '打开页面',
  },
  write: {
    notSent: '未连接。更改未生效。',
    unknown: '无法确认更改是否已生效。请重试。',
    unknownCheck: '无法确认更改是否已生效。重试前请先查看结果。',
  },
  fileHeld: '此页面中的一个文件未被接受，因此页面无法保存。文字已保留在此设备上。请移除该文件后再保存。',
  signIn: {
    again: '登录未完成，请重试。',
    code: '登录未完成，请重新获取验证码。',
  },
  // App 中保留在设备上的空间由引擎提供，引擎没有响应时用下面的 local，但说的是“此设备”，手机上也是。
  // brief 在 375 px 宽的窗口中连同前面一句不超过两行。
  engine: {
    kept: '已写的内容保存在此设备上，PetalBook 恢复响应后会自动保存到页面。',
    keptBrief: '内容保留在此设备上，稍后自动保存。',
    keptShort: '内容保留在此设备上',
  },
  // 这台电脑上的页面（lib/place）没有网络连接可言：没有响应的是应用本身。这里写出的部分整段替换上面的同名部分。
  local: {
    reach: {
      offline: { title: 'PetalBook 没有响应', body: '应用会继续尝试。如仍未恢复，请重新启动应用。' },
      none: { title: 'PetalBook 没有响应', body: '应用会继续尝试。如仍未恢复，请重新启动应用。' },
      network: { title: 'PetalBook 没有响应', body: '应用会继续尝试。如仍未恢复，请重新启动应用。' },
      server: { title: 'PetalBook 没有响应', body: '应用会继续尝试。如仍未恢复，请重新启动应用。' },
    },
    notKept: '暂时无法显示这一页。PetalBook 恢复响应后会自动打开。',
    screen: 'PetalBook 恢复响应后会自动打开。',
    label: {
      away: 'PetalBook 没有响应',
      unstable: 'PetalBook 的响应不稳定。',
      slow: 'PetalBook 响应较慢',
      loading: '加载时间比平时长。',
    },
    bar: {
      region: '状态',
      reason: { offline: '', network: '', server: '' },
      kept: '已写的内容保存在这台电脑上，PetalBook 恢复响应后会自动保存到页面。',
      keptBrief: '已写的内容保存在这台电脑上，稍后会自动保存到页面。',
      keptShort: '内容保存在这台电脑上',
      trying: '正在重试',
      still: '仍没有响应',
      back: 'PetalBook 已恢复响应',
    },
    under: {
      page: { title: '暂时打不开这一页', body: 'PetalBook 恢复响应后会自动打开。' },
      part: { title: '暂时无法加载', body: '应用会继续尝试。' },
    },
    kept: {
      at: (when: string) => `这是 ${when} 的版本。`,
      asking: '正在更新…',
      later: 'PetalBook 恢复响应后可以编辑。',
    },
    unread: {
      title: 'PetalBook 没有响应，暂时打不开这一页',
      kept: '已写的内容保存在这台电脑上。',
      asking: '正在等待 PetalBook 响应…',
      back: 'PetalBook 已恢复响应',
      open: '打开页面',
    },
    write: {
      notSent: 'PetalBook 没有响应。更改未生效。',
      unknown: '无法确认更改是否已生效。请重试。',
      unknownCheck: '无法确认更改是否已生效。重试前请先查看结果。',
    },
  },
}
