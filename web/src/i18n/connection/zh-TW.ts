// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 与服务器的连接：无法连接的原因，以及没有收到回应的请求（docs/design/connection.md）。

export const connectionZhTW = {
  // 无法连接。原因只取自最近一次探测；浏览器不说明原因时不做猜测。
  reach: {
    // 仅当系统报告没有网络时使用。
    offline: {
      title: '目前沒有網路連線',
      body: '請檢查網路。應用程式會繼續嘗試連線。',
    },
    none: {
      title: '無法連線至 PetalBook',
      body: '請檢查網路、VPN 或代理設定。應用程式會繼續嘗試連線。',
    },
    network: {
      title: '無法透過此網路連線至 PetalBook',
      body: '此網路可能需要先登入，或攔截了連線。請完成網路登入，或更換網路。',
    },
    server: {
      title: 'PetalBook 暫時不可用',
      body: '應用程式會繼續嘗試連線。',
    },
  },
  // 没有网络或无法连接时，替换上面那句话：尚未读取的页面内，以及整屏。
  notKept: '這一頁還沒有儲存到此裝置。網路恢復後會自動開啟。',
  screen: '請檢查網路連線。網路恢復後會自動開啟。',
  // 窗口底部的提示。
  label: {
    away: '未連線',
    unstable: '網路連線不穩定。',
    slow: '網路較慢',
    loading: '載入時間比平時長。',
  },
  // 窗口顶部的提示条：未连接。
  bar: {
    region: '連線狀態',
    // 原因只取自最近一次探测；没有回应时浏览器不说明原因，只写“未连接”。
    reason: {
      offline: '裝置目前沒有網路',
      network: '此網路可能需要先登入',
      server: 'PetalBook 暫時不可用',
    },
    // 仅当此设备上的内容都会自动发送时使用；brief 用于窄窗口，short 用于上方另有提示条时的一行。
    kept: '已寫的內容儲存在此裝置上，恢復連線後會自動傳送。',
    keptBrief: '已寫的內容儲存在此裝置上，恢復連線後會自動傳送。',
    keptShort: '內容儲存在此裝置上',
    // 替换“未连接”，后面的话不变。
    trying: '正在重試',
    still: '仍未連線',
    back: '已恢復連線',
  },
  // 页面内的提示，状态已由顶部的提示条说明时使用：只说明这一处，以及之后会怎样。
  under: {
    page: { title: '暫時無法開啟這一頁', body: '恢復連線後會自動開啟。' },
    part: { title: '暫時無法載入', body: '應用程式會繼續嘗試連線。' },
  },
  // App 在读取到最新内容之前，先显示此设备上保存的页面，只能阅读。
  kept: {
    at: (when: string) => `這是此裝置上 ${when} 的版本。`,
    asking: '正在更新…',
    later: '恢復連線後可以編輯。',
  },
  // 服务器不再支持此版本的应用（lib/appTooOld）：顶部提示条，以及设备上保存的页面。
  old: {
    title: '應用程式版本過舊，請更新應用程式',
    kept: '已寫的內容儲存在此裝置上，更新後會自動傳送。',
    // With the title and a button it has two lines of 320 px.
    keptBrief: '內容儲存在此裝置上，更新後傳送。',
    keptShort: '內容儲存在此裝置上',
    later: '更新應用程式後可以編輯。',
    // Opens the app's page in its store.
    update: '更新',
    updateFailed: '無法開啟應用程式商店。請在應用程式商店中更新此應用程式。',
    // Only the interface in the app is too old: the app gets it by itself, and uses it from its next start.
    interface: { title: '目前版本過舊，請重新啟動應用程式以更新', later: '重新啟動應用程式後可以編輯。' },
  },
  // A newer version made the page that is open (lib/newerPage). With a button it has two lines of 320 px, `short` one.
  newer: {
    update: '此頁面由較新版本的應用程式建立，目前版本只能檢視。請更新應用程式後編輯。',
    updateBrief: '由較新版本建立，更新後可編輯。',
    view: '此頁面由較新版本的 PetalBook 建立，目前版本只能檢視，不能修改。',
    short: '此頁面只能檢視',
    // 其上有尚未保存的文字，可以复制。
    kept: '此頁面由較新版本建立，目前版本只能檢視。你尚未儲存的文字已保留。',
    keptBrief: '由較新版本建立，文字已保留。',
    keptShort: '未儲存的文字已保留',
    copy: '複製',
    copied: '已複製',
    copyFailed: '無法複製。',
  },
  tryAgain: '重試',
  // Starts what of the app has stopped.
  restart: '重新啟動',
  // 标题与其后的一句，连成一段。
  whole: (title: string, body: string) => `${title}。${body}`,
  part: '此部分無法載入。',
  // 要打开的页面尚未读取而又无法连接：停留在原页面，并如此说明；恢复连接后可以打开。
  unread: {
    title: '未連線，暫時無法開啟這一頁',
    kept: '已寫的內容儲存在此裝置上。',
    asking: '正在等待伺服器回應…',
    back: '已恢復連線',
    open: '開啟頁面',
  },
  write: {
    notSent: '未連線。變更未生效。',
    unknown: '無法確認變更是否已生效。請重試。',
    unknownCheck: '無法確認變更是否已生效。重試前請先檢視結果。',
  },
  fileHeld: '此頁面中的一個檔案未被接受，因此頁面無法儲存。文字已保留在此裝置上。請移除該檔案後再儲存。',
  signIn: {
    again: '登入未完成，請重試。',
    code: '登入未完成，請重新取得驗證碼。',
  },
  // App 中保留在设备上的空间由引擎提供，引擎没有响应时用下面的 local，但说的是“此设备”，手机上也是。
  // brief 在 375 px 宽的窗口中连同前面一句不超过两行。
  engine: {
    kept: '已寫的內容儲存在此裝置上，PetalBook 恢復回應後會自動儲存到頁面。',
    keptBrief: '內容保留在此裝置上，稍後自動儲存。',
    keptShort: '內容保留在此裝置上',
  },
  // 这台电脑上的页面（lib/place）没有网络连接可言：没有响应的是应用本身。这里写出的部分整段替换上面的同名部分。
  local: {
    reach: {
      offline: { title: 'PetalBook 沒有回應', body: '應用程式會繼續嘗試。如仍未恢復，請重新啟動應用程式。' },
      none: { title: 'PetalBook 沒有回應', body: '應用程式會繼續嘗試。如仍未恢復，請重新啟動應用程式。' },
      network: { title: 'PetalBook 沒有回應', body: '應用程式會繼續嘗試。如仍未恢復，請重新啟動應用程式。' },
      server: { title: 'PetalBook 沒有回應', body: '應用程式會繼續嘗試。如仍未恢復，請重新啟動應用程式。' },
    },
    notKept: '暫時無法顯示這一頁。PetalBook 恢復回應後會自動開啟。',
    screen: 'PetalBook 恢復回應後會自動開啟。',
    label: {
      away: 'PetalBook 沒有回應',
      unstable: 'PetalBook 的回應不穩定。',
      slow: 'PetalBook 回應較慢',
      loading: '載入時間比平時長。',
    },
    bar: {
      region: '狀態',
      reason: { offline: '', network: '', server: '' },
      kept: '已寫的內容儲存在這台電腦上，PetalBook 恢復回應後會自動儲存到頁面。',
      keptBrief: '已寫的內容儲存在這台電腦上，稍後會自動儲存到頁面。',
      keptShort: '內容儲存在這台電腦上',
      trying: '正在重試',
      still: '仍沒有回應',
      back: 'PetalBook 已恢復回應',
    },
    under: {
      page: { title: '暫時無法開啟這一頁', body: 'PetalBook 恢復回應後會自動開啟。' },
      part: { title: '暫時無法載入', body: '應用程式會繼續嘗試。' },
    },
    kept: {
      at: (when: string) => `這是 ${when} 的版本。`,
      asking: '正在更新…',
      later: 'PetalBook 恢復回應後可以編輯。',
    },
    unread: {
      title: 'PetalBook 沒有回應，暫時無法開啟這一頁',
      kept: '已寫的內容儲存在這台電腦上。',
      asking: '正在等待 PetalBook 回應…',
      back: 'PetalBook 已恢復回應',
      open: '開啟頁面',
    },
    write: {
      notSent: 'PetalBook 沒有回應。變更未生效。',
      unknown: '無法確認變更是否已生效。請重試。',
      unknownCheck: '無法確認變更是否已生效。重試前請先檢視結果。',
    },
  },
}
