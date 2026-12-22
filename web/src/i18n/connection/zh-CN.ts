// 与服务器的连接：无法连接的原因，以及没有收到回应的请求（docs/design/connection.md）。

export const connectionZhCN = {
  // 无法连接。原因只取自最近一次探测；浏览器不说明原因时不做猜测。
  reach: {
    none: {
      title: '无法连接到 PetalBook。',
      body: '请检查网络连接。部分网络（例如酒店网络）需要先登录。',
    },
    network: {
      title: '无法通过此网络连接 PetalBook。',
      body: '此网络可能需要先登录。',
    },
    server: {
      title: 'PetalBook 暂时无法使用。',
      body: '恢复后将自动连接。',
    },
  },
  // 窗口底部的提示。
  label: {
    away: '未连接',
    unstable: '网络连接不稳定。',
    slow: '网络较慢',
    loading: '加载时间比平时长。',
  },
  tryAgain: '重试',
  // 标题与其后的一句，连成一段。
  whole: (title: string, body: string) => `${title}${body}`,
  part: '此部分无法加载。',
  write: {
    notSent: '未连接。更改未生效。',
    unknown: '无法确认更改是否已生效。请重试。',
    unknownCheck: '无法确认更改是否已生效。重试前请先查看结果。',
  },
  signIn: {
    again: '登录未完成，请重试。',
    code: '登录未完成，请重新获取验证码。',
  },
}
