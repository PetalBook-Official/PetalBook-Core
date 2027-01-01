// What the search finds inside each page of the administration that no registry describes (the settings themselves come
// from the settings the server lists), by the texts the page shows. find/anchors.test.tsx opens every page and fails for
// an anchor that leads nowhere.

import type { Anchor } from '@/components/find/types'
import type { Shown } from './thirdParty/held'

// What of a page is there for this administrator. A context that says nothing of it has all; one that does has what it
// names, so that nothing is listed before it is known and then taken away.
export interface AnchorContext {
  // Whether the console is the whole site's; unsaid, both are listed.
  site?: boolean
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
  // The site's tab is the service and its keys, an organization's its own service; the settings of sign-in are lines,
  // found by their names.
  'security/captcha': [
    { at: (w) => w.security.captcha.title, help: (w) => w.security.captcha.help, when: (c) => c.site !== false },
    { at: (w) => w.security.captcha.provider, when: (c) => c.site !== false },
    { at: (w) => w.mail.orgCaptcha.title, when: (c) => c.site !== true },
    { at: (w) => w.mail.orgCaptcha.test, when: (c) => c.site !== true },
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
  'settings/daily': [{ at: (w) => w.mail.orgDaily.title, help: (w) => w.mail.orgDaily.help }],
  'users/welcome': [{ at: (w) => w.welcome.title }],
}
