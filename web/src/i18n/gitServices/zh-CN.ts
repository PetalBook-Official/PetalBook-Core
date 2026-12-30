// 空间可以连接的 Git 服务。

import type { GitServicesMessages } from '../gitServicesTypes.ts'

export const gitServicesZhCN: GitServicesMessages = {
  accepted: '本站接受的 Git 服务：',
  any: '本站接受任何 Git 服务器上的仓库。默认不能连接不支持按需获取的主机，管理员可以允许。',
  unknown: '可用的主机由管理员决定。',
  refused: (host) => `本站不接受 ${host} 上的仓库。`,
  full: (host) => `${host} 不支持按需获取文件内容，默认不能连接。管理员可以允许，服务器将保存完整副本，占用更多空间。`,
  fullMark: '（不支持按需获取）',
  join: '、',
  github: 'GitHub 账号授权',
  ssh: (names) => (names ? `适用于部署密钥可写入仓库的服务，如 ${names}。` : '适用于部署密钥可写入仓库的服务。'),
  readOnlyKeys: 'Bitbucket 的访问密钥只能读取，不能使用。',
  token: (names) =>
    names ? `适用于可用访问令牌经 HTTPS 读写仓库的服务，如 ${names}。` : '适用于可用访问令牌经 HTTPS 读写仓库的服务。',
  githubOnly: '仅适用于 GitHub。',
  device: '支持 HTTPS 或 SSH 访问的 Git 服务均可使用。仓库完整保存在此设备上。',
}
