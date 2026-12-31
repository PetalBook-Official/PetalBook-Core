// The features of a tenant (docs/api.md, "Features") in words, in the language of the page: what an error says is
// turned off (403 feature_off names the key) and what a page says of a part it does not show. The keys are the
// server's; a key this list does not have is shown as it is.

import type { FeatureKey } from '@/api/types.ts'
import { pick } from './current.ts'

const zhCN: Record<FeatureKey, string> = {
  'features.tokens': '访问令牌',
  'features.mcp': 'MCP',
  'features.tenancy': '多个组织',
  'features.passkeys': '通行密钥',
  'features.adminView': '管理员查看空间内容',
  'features.auditDownload': '审计日志下载',
  'features.tenantAudit': '组织的审计日志',
  'features.ownSso': '组织自己的单点登录',
  'features.domains': '认领邮箱域名',
  'features.idpAdmins': '由身份提供方指定管理员',
  'features.ownCaptcha': '组织自己的验证码',
  'features.ownConnections': '组织自己的代码托管连接',
  'features.ownDaily': '组织自己的每日一句',
  'features.githubConnect': '连接 GitHub',
  'features.customRoles': '组织自己的角色',
  'features.scim': 'SCIM 自动同步',
  'features.feedback': '站内反馈',
  'features.offline': '离线副本',
  'mail.ownSender': '组织自己的发信服务器',
  'accounts.multipleEmails': '一个账号多个邮箱',
  'features.orgCreation': '自己创建组织',
}

const en: Record<FeatureKey, string> = {
  'features.tokens': 'API tokens',
  'features.mcp': 'MCP',
  'features.tenancy': 'several organizations',
  'features.passkeys': 'passkeys',
  'features.adminView': 'administrators viewing space contents',
  'features.auditDownload': 'audit log download',
  'features.tenantAudit': 'the organization’s audit log',
  'features.ownSso': 'the organization’s own single sign-on',
  'features.domains': 'claiming email domains',
  'features.idpAdmins': 'administrators named by the identity provider',
  'features.ownCaptcha': 'the organization’s own CAPTCHA',
  'features.ownConnections': 'the organization’s own repository connections',
  'features.ownDaily': 'the organization’s own daily text',
  'features.githubConnect': 'connecting GitHub',
  'features.customRoles': 'the organization’s own roles',
  'features.scim': 'SCIM provisioning',
  'features.feedback': 'in-app feedback',
  'features.offline': 'offline copies',
  'mail.ownSender': 'the organization’s own mail server',
  'accounts.multipleEmails': 'more than one email address per account',
  'features.orgCreation': 'organizations people create themselves',
}

const names: Record<string, string> = pick({ 'en-US': en, 'zh-CN': zhCN })

// The words for a feature key, or the key itself when there are none; undefined for no key.
export function featureName(key: string | undefined): string | undefined {
  if (key === undefined) return undefined
  return Object.hasOwn(names, key) ? names[key] : key
}
