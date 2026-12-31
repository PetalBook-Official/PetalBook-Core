// The features of a tenant (docs/api.md, "Features") in words, in the language of the page: what an error says is
// turned off (403 feature_off names the key) and what a page says of a part it does not show. The keys are the
// server's; a key this list does not have is shown as it is.

import type { FeatureKey } from '@/api/types.ts'
import { pick } from './current.ts'
import { featureNamesZhCN } from './featureNames/zh-CN.ts'
import { zhTW } from './zhTW.ts'

const en: Record<FeatureKey, string> = {
  'tokens.access': 'API tokens',
  'thirdParty.access': 'Third-party apps',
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

const names: Record<string, string> = pick({ 'en-US': en, 'zh-CN': featureNamesZhCN, 'zh-TW': zhTW.featureNamesZhTW })

// The words for a feature key, or the key itself when there are none; undefined for no key.
export function featureName(key: string | undefined): string | undefined {
  if (key === undefined) return undefined
  return Object.hasOwn(names, key) ? names[key] : key
}
