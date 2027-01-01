import type { AdminSection } from '@/lib/urls'

// Where each setting of the site stands: on the last tab of the section it is about. `common` comes first and in this order;
// `all` names the keys, or their beginnings (ending in a dot).
export const SETTING_PLACES: Partial<Record<AdminSection, { common: readonly string[]; all: readonly string[] }>> = {
  users: {
    common: [
      'registration.mode',
      'registration.approval',
      'registration.domains',
      'quota.spacesPerPerson',
      'quota.bytesPerPerson',
      'quota.pagesPerPerson',
    ],
    all: ['registration.', 'people.', 'users.', 'accounts.', 'admin.', 'groups.', 'language.', 'features.adminView'],
  },
  tenants: {
    common: ['features.tenancy', 'features.orgCreation', 'orgCreation.perPerson', 'orgCreation.plan'],
    all: [
      'orgCreation.',
      'tenants.',
      'domains.',
      'quota.',
      'features.own',
      'features.domains',
      'features.idpAdmins',
      'features.scim',
      'features.customRoles',
    ],
  },
  spaces: {
    common: [
      'sharing.maxOpen',
      'sharing.maxEdit',
      'sharing.spaceDefault',
      'publishing.site',
      'publishing.githubPages',
      'recycle.days',
    ],
    all: ['sharing.', 'publishing.', 'recycle.', 'features.offline'],
  },
  storage: {
    common: ['storage.mode', 'storage.assets', 'files.maxBytes', 'attachments.types'],
    all: ['storage.', 'files.', 'attachments.', 'drop.', 'cache.', 'connections.', 'features.githubConnect'],
  },
  exports: { common: ['exports.members', 'exports.days', 'exports.maxBytes'], all: ['exports.'] },
  security: {
    common: [
      'signin.mode',
      'signin.social',
      'signin.emailCode',
      'features.passkeys',
      'sessions.maxDays',
      'sessions.idleDays',
    ],
    all: ['signin.', 'sessions.', 'captcha.', 'apps.'],
  },
  mail: { common: ['mail.useSite', 'todos.email'], all: ['mail.', 'todos.'] },
  links: { common: ['legal.termsUrl', 'legal.privacyUrl', 'legal.contact'], all: ['legal.'] },
  statistics: { common: ['usage.overview'], all: ['usage.'] },
  audit: {
    common: ['audit.signins', 'audit.keepDays', 'features.tenantAudit'],
    all: ['audit.', 'features.auditDownload'],
  },
  reports: { common: ['moderation.filter', 'moderation.respondHours', 'moderation.keepDays'], all: ['moderation.'] },
  feedback: { common: ['features.feedback', 'feedback.publicUrl'], all: ['feedback.'] },
  status: {
    common: ['rate.apiPerMinute', 'rate.mailPerDay', 'jobs.maxRunning'],
    all: ['rate.', 'limits.', 'outbound.', 'jobs.'],
  },
}

const fits = (key: string, m: string) => key === m || ((m.endsWith('.') || m === 'features.own') && key.startsWith(m))

export function placeOf(key: string): AdminSection | undefined {
  const places = Object.entries(SETTING_PLACES) as [
    AdminSection,
    { common: readonly string[]; all: readonly string[] },
  ][]
  return (places.find(([, p]) => p.common.includes(key)) ??
    places.find(([, p]) => p.all.some((m) => fits(key, m))))?.[0]
}
