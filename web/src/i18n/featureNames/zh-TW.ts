// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

import type { FeatureKey } from '@/api/types.ts'

export const featureNamesZhTW: Record<FeatureKey, string> = {
  'tokens.access': '存取權杖',
  'thirdParty.access': '第三方應用程式',
  'features.tenancy': '多個組織',
  'features.passkeys': '通行密鑰',
  'features.adminView': '管理員檢視空間內容',
  'features.auditDownload': '稽核記錄下載',
  'features.tenantAudit': '組織的稽核記錄',
  'features.ownSso': '組織自己的單一登入',
  'features.domains': '認領電子郵件網域',
  'features.idpAdmins': '由身分提供者指定管理員',
  'features.ownCaptcha': '組織自己的驗證碼',
  'features.ownConnections': '組織自己的程式碼代管連線',
  'features.ownDaily': '組織自己的每日文字',
  'features.githubConnect': '連接 GitHub',
  'features.customRoles': '組織自己的角色',
  'features.scim': 'SCIM 自動同步',
  'features.feedback': '站內意見回饋',
  'features.offline': '離線副本',
  'mail.ownSender': '組織自己的寄件伺服器',
  'accounts.multipleEmails': '一個帳號多個電子郵件',
  'features.orgCreation': '自己建立組織',
}
