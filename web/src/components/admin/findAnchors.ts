// What the search finds inside each page of the administration that no registry describes (the settings themselves come
// from the settings the server lists), by the texts the page shows. find/anchors.test.tsx opens every page and fails for
// an anchor that leads nowhere.

import type { Anchor } from '@/components/find/types'
import type { Shown } from './thirdParty/held'

// What of a page is there for this administrator. A context that says nothing of it has all; one that does has what it
// names, so that nothing is listed before it is known and then taken away.
export interface AnchorContext {
  thirdParty?: Partial<Record<keyof Shown, boolean>>
}
const part =
  (...of: (keyof Shown)[]) =>
  (c: AnchorContext) =>
    !c.thirdParty || of.some((k) => c.thirdParty![k])

// By `section/tab` (adminNav).
export const ADMIN_ANCHORS: Partial<Record<string, readonly Anchor<AnchorContext>[]>> = {
  'storage/usage': [{ at: (w) => w.usage.admin.people, help: (w) => w.usage.admin.peopleHelp }],
  'storage/rules': [
    {
      at: (w) => w.storage.admin.where,
      help: (w) => `${w.storage.admin.cache.title} ${w.storage.admin.cache.help}`,
    },
    // (The platform is a line only where a level asks for repositories: its words are found with the level.)
    {
      at: (w) => w.storage.admin.remotes.title,
      help: (w) =>
        `${w.storage.admin.remotes.help} ${w.storage.admin.remotes.require} ${w.storage.admin.remotes.requireHelp}`,
    },
    { at: (w) => w.storage.admin.hosts.title, help: (w) => w.storage.admin.hosts.help },
    { at: (w) => w.storage.admin.local.title, help: (w) => w.storage.admin.local.help },
    { at: (w) => w.storage.admin.assets.title, help: (w) => w.storage.admin.assets.help },
  ],
  'storage/budget': [
    { at: (w) => w.pressure.title, help: (w) => w.pressure.intro },
    { at: (w) => w.pressure.budget.title, help: (w) => w.pressure.budget.help },
    { at: (w) => w.pressure.recent.title },
    { at: (w) => w.pressure.partialSync.title },
  ],
  'storage/site': [{ at: (w) => w.siteStorage.title, help: (w) => w.siteStorage.intro }],
  'storage/bucket': [{ at: (w) => w.bucket.title, help: (w) => w.bucket.intro }],
  'storage/target': [{ at: (w) => w.storageTarget.title, help: (w) => w.storageTarget.intro }],
  'security/signin': [
    { at: (w) => w.security.login.title, help: (w) => w.security.login.help },
    { at: (w) => w.security.login.mode },
    { at: (w) => w.security.login.ssoOnly },
    { at: (w) => w.security.passkeys.title, help: (w) => w.security.passkeys.help },
    { at: (w) => w.security.passkeys.enabled },
    { at: (w) => w.security.passkeys.requireRoles },
    { at: (w) => w.security.captcha.title, help: (w) => w.security.captcha.help },
    { at: (w) => w.security.captcha.provider },
    { at: (w) => w.security.captcha.contexts },
    { at: (w) => w.security.lockout.title },
    // (The duration and the scope are not there while lockout is off, nor a site key and a secret for the built-in
    // captcha: the tab finds those.)
    { at: (w) => w.security.lockout.enabled },
    { at: (w) => w.security.limits.title, help: (w) => w.security.limits.help },
    { at: (w) => w.security.limits.perMinute, help: (w) => w.security.limits.perMinuteHelp },
    { at: (w) => w.security.limits.maxFailures, help: (w) => w.security.limits.maxFailuresHelp },
    { at: (w) => w.security.limits.maxAddressFailures, help: (w) => w.security.limits.maxAddressFailuresHelp },
    { at: (w) => w.security.limits.windowMinutes },
    { at: (w) => w.security.limits.sessionIdleDays },
    { at: (w) => w.security.limits.sessionMaxDays, help: (w) => w.security.limits.sessionMaxHelp },
  ],
  'security/access': [
    { at: (w) => w.thirdParty.admin.appsTitle, when: part('level', 'list', 'days') },
    { at: (w) => w.thirdParty.admin.level, when: part('level') },
    { at: (w) => w.thirdParty.admin.allowed, when: part('list') },
    { at: (w) => w.thirdParty.admin.connected, when: part('apps') },
    { at: (w) => w.thirdParty.tokens.title, when: part('tokens') },
  ],
  'daily/settings': [
    { at: (w) => w.admin.daily.allowTitle },
    { at: (w) => w.admin.daily.allowOwn },
    { at: (w) => w.admin.daily.allowApi },
    { at: (w) => w.admin.daily.languagesTitle, help: (w) => w.admin.daily.languagesHelp },
    { at: (w) => w.admin.daily.defaultTitle, help: (w) => w.admin.daily.defaultHelp },
  ],
  'tenants/tenants': [{ at: (w) => w.tenants.tenancy.title }, { at: (w) => w.tenants.list.title }],
  'status/status': [{ at: (w) => w.systemStatus.server.title }],
  'settings/hosts': [{ at: (w) => w.hosts.title, help: (w) => w.hosts.help }],
  // (The test of a server, the guides and what the site has not granted come and go: the tab finds those.)
  'settings/mail': [{ at: (w) => w.mail.org.title }],
  'settings/captcha': [{ at: (w) => w.mail.orgCaptcha.title }, { at: (w) => w.mail.orgCaptcha.test }],
  'settings/daily': [{ at: (w) => w.mail.orgDaily.title, help: (w) => w.mail.orgDaily.help }],
  'settings/welcome': [{ at: (w) => w.welcome.title }],
}
