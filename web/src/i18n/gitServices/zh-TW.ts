// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// 空间可以连接的 Git 服务。

import type { GitServicesMessages } from '../gitServicesTypes.ts'

export const gitServicesZhTW: GitServicesMessages = {
  accepted: '本站接受的 Git 服務：',
  any: '本站接受任何 Git 伺服器上的儲存庫。預設不能連線不支援按需取得的主機，管理員可以允許。',
  unknown: '可用的主機由管理員決定。',
  refused: (host) => `本站不接受 ${host} 上的儲存庫。`,
  full: (host) => `${host} 不支援按需取得檔案內容，預設不能連線。管理員可以允許，伺服器將儲存完整副本，佔用更多空間。`,
  fullMark: '（不支援按需取得）',
  join: '、',
  github: 'GitHub 帳號授權',
  ssh: (names) => (names ? `適用於部署金鑰可寫入儲存庫的服務，如 ${names}。` : '適用於部署金鑰可寫入儲存庫的服務。'),
  readOnlyKeys: 'Bitbucket 的存取金鑰只能讀取，不能使用。',
  token: (names) =>
    names
      ? `適用於可用存取權杖經 HTTPS 讀寫儲存庫的服務，如 ${names}。`
      : '適用於可用存取權杖經 HTTPS 讀寫儲存庫的服務。',
  githubOnly: '僅適用於 GitHub。',
  device: '支援 HTTPS 或 SSH 存取的 Git 服務均可使用。儲存庫完整儲存在此裝置上。',
}
