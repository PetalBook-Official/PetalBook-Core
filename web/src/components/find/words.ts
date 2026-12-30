// Every text the search reads, in each language at once: a setting is found by its Chinese and its English name whichever
// language is on. Read with the index, at the first use.

import { content, dictionaries, type Content } from '@/i18n'
import { findEn } from '@/i18n/find/en-US.ts'
import { findZhCN } from '@/i18n/find/zh-CN.ts'
import { consoleEn } from '@/i18n/console/en-US.ts'
import { consoleZhCN } from '@/i18n/console/zh-CN.ts'
import { tenantsEn } from '@/i18n/tenants/en-US.ts'
import { tenantsZhCN } from '@/i18n/tenants/zh-CN.ts'
import { notifyEn } from '@/i18n/notify/en-US.ts'
import { notifyZhCN } from '@/i18n/notify/zh-CN.ts'
import { groupsEn } from '@/i18n/groups/en-US.ts'
import { groupsZhCN } from '@/i18n/groups/zh-CN.ts'
import { peopleEn } from '@/i18n/people/en-US.ts'
import { peopleZhCN } from '@/i18n/people/zh-CN.ts'
import { mailEn } from '@/i18n/mail/en-US.ts'
import { mailZhCN } from '@/i18n/mail/zh-CN.ts'
import { myExportsEn } from '@/i18n/myExports/en-US.ts'
import { myExportsZhCN } from '@/i18n/myExports/zh-CN.ts'
import { deleteAccountEn } from '@/i18n/deleteAccount/en-US.ts'
import { deleteAccountZhCN } from '@/i18n/deleteAccount/zh-CN.ts'
import { signinEn } from '@/i18n/signin/en-US.ts'
import { signinZhCN } from '@/i18n/signin/zh-CN.ts'
import { clientsEn } from '@/i18n/clients/en-US.ts'
import { clientsZhCN } from '@/i18n/clients/zh-CN.ts'
import { oauthEn } from '@/i18n/oauth/en-US.ts'
import { oauthZhCN } from '@/i18n/oauth/zh-CN.ts'
import { blockingEn } from '@/i18n/blocking/en-US.ts'
import { blockingZhCN } from '@/i18n/blocking/zh-CN.ts'
import { tokensEn } from '@/i18n/tokens/en-US.ts'
import { tokensZhCN } from '@/i18n/tokens/zh-CN.ts'
import { githubEn } from '@/i18n/github/en-US.ts'
import { githubZhCN } from '@/i18n/github/zh-CN.ts'
import { orgsEn } from '@/i18n/orgs/en-US.ts'
import { orgsZhCN } from '@/i18n/orgs/zh-CN.ts'
import { templatesEn } from '@/i18n/templates/en-US.ts'
import { templatesZhCN } from '@/i18n/templates/zh-CN.ts'
import { propsEn } from '@/i18n/props/en-US.ts'
import { propsZhCN } from '@/i18n/props/zh-CN.ts'
import { homeEn } from '@/i18n/home/en-US.ts'
import { homeZhCN } from '@/i18n/home/zh-CN.ts'
import { movesEn } from '@/i18n/moves/en-US.ts'
import { movesZhCN } from '@/i18n/moves/zh-CN.ts'
import { usageEn } from '@/i18n/usage/en-US.ts'
import { usageZhCN } from '@/i18n/usage/zh-CN.ts'
import { publishEn } from '@/i18n/publish/en-US.ts'
import { publishZhCN } from '@/i18n/publish/zh-CN.ts'
import { deviceStorageEn } from '@/i18n/deviceStorage/en-US.ts'
import { deviceStorageZhCN } from '@/i18n/deviceStorage/zh-CN.ts'
import { pressureEn } from '@/i18n/pressure/en-US.ts'
import { pressureZhCN } from '@/i18n/pressure/zh-CN.ts'
import { copyPagesEn } from '@/i18n/copyPages/en-US.ts'
import { copyPagesZhCN } from '@/i18n/copyPages/zh-CN.ts'
import { domainsEn } from '@/i18n/domains/en-US.ts'
import { domainsZhCN } from '@/i18n/domains/zh-CN.ts'
import { hostsEn } from '@/i18n/hosts/en-US.ts'
import { hostsZhCN } from '@/i18n/hosts/zh-CN.ts'
import { scimEn } from '@/i18n/scim/en-US.ts'
import { scimZhCN } from '@/i18n/scim/zh-CN.ts'
import { welcomeEn } from '@/i18n/welcome/en-US.ts'
import { welcomeZhCN } from '@/i18n/welcome/zh-CN.ts'
import { filterEn } from '@/i18n/filter/en-US.ts'
import { filterZhCN } from '@/i18n/filter/zh-CN.ts'
import { manageEn } from '@/i18n/manage/en-US.ts'
import { manageZhCN } from '@/i18n/manage/zh-CN.ts'
import { securityEn } from '@/i18n/security/en-US.ts'
import { securityZhCN } from '@/i18n/security/zh-CN.ts'
import { storageEn } from '@/i18n/storage/en-US.ts'
import { storageZhCN } from '@/i18n/storage/zh-CN.ts'
import { storageTargetEn } from '@/i18n/storageTarget/en-US.ts'
import { storageTargetZhCN } from '@/i18n/storageTarget/zh-CN.ts'
import { siteStorageEn } from '@/i18n/siteStorage/en-US.ts'
import { siteStorageZhCN } from '@/i18n/siteStorage/zh-CN.ts'
import { bucketEn } from '@/i18n/bucket/en-US.ts'
import { bucketZhCN } from '@/i18n/bucket/zh-CN.ts'
import { systemStatusEn } from '@/i18n/systemStatus/en-US.ts'
import { systemStatusZhCN } from '@/i18n/systemStatus/zh-CN.ts'
import { ipPlacesEn } from '@/i18n/ipPlaces/en-US.ts'
import { ipPlacesZhCN } from '@/i18n/ipPlaces/zh-CN.ts'
import { announcementsEn } from '@/i18n/announcements/en-US.ts'
import { announcementsZhCN } from '@/i18n/announcements/zh-CN.ts'
import { feedbackAdminEn } from '@/i18n/feedbackAdmin/en-US.ts'
import { feedbackAdminZhCN } from '@/i18n/feedbackAdmin/zh-CN.ts'
import { safeguardsEn } from '@/i18n/safeguards/en-US.ts'
import { safeguardsZhCN } from '@/i18n/safeguards/zh-CN.ts'
import { rolesEn } from '@/i18n/roles/en-US.ts'
import { rolesZhCN } from '@/i18n/roles/zh-CN.ts'
import { reportsAdminEn } from '@/i18n/reportsAdmin/en-US.ts'
import { reportsAdminZhCN } from '@/i18n/reportsAdmin/zh-CN.ts'
import { moderationEn } from '@/i18n/moderation/en-US.ts'
import { moderationZhCN } from '@/i18n/moderation/zh-CN.ts'
import { adminEn } from '@/i18n/admin/en-US.ts'
import { adminZhCN } from '@/i18n/admin/zh-CN.ts'
import { aboutEn } from '@/i18n/about/en-US.ts'
import { aboutZhCN } from '@/i18n/about/zh-CN.ts'
import { licensesEn } from '@/i18n/licenses/en-US.ts'
import { licensesZhCN } from '@/i18n/licenses/zh-CN.ts'
import { setupEn } from '@/i18n/setup/en-US.ts'
import { setupZhCN } from '@/i18n/setup/zh-CN.ts'

export const BAGS = {
  'en-US': {
    t: dictionaries['en-US'],
    find: findEn,
    console: consoleEn,
    tenants: tenantsEn,
    notify: notifyEn,
    groups: groupsEn,
    people: peopleEn,
    mail: mailEn,
    myExports: myExportsEn,
    deleteAccount: deleteAccountEn,
    signin: signinEn,
    clients: clientsEn,
    oauth: oauthEn,
    blocking: blockingEn,
    tokens: tokensEn,
    github: githubEn,
    orgs: orgsEn,
    templates: templatesEn,
    props: propsEn,
    home: homeEn,
    moves: movesEn,
    usage: usageEn,
    publish: publishEn,
    deviceStorage: deviceStorageEn,
    pressure: pressureEn,
    copyPages: copyPagesEn,
    domains: domainsEn,
    hosts: hostsEn,
    scim: scimEn,
    welcome: welcomeEn,
    filter: filterEn,
    manage: manageEn,
    security: securityEn,
    storage: storageEn,
    storageTarget: storageTargetEn,
    siteStorage: siteStorageEn,
    bucket: bucketEn,
    systemStatus: systemStatusEn,
    ipPlaces: ipPlacesEn,
    announcements: announcementsEn,
    feedbackAdmin: feedbackAdminEn,
    safeguards: safeguardsEn,
    roles: rolesEn,
    reportsAdmin: reportsAdminEn,
    moderation: moderationEn,
    admin: adminEn,
    about: aboutEn,
    licenses: licensesEn,
    setup: setupEn,
  },
  'zh-CN': {
    t: dictionaries['zh-CN'],
    find: findZhCN,
    console: consoleZhCN,
    tenants: tenantsZhCN,
    notify: notifyZhCN,
    groups: groupsZhCN,
    people: peopleZhCN,
    mail: mailZhCN,
    myExports: myExportsZhCN,
    deleteAccount: deleteAccountZhCN,
    signin: signinZhCN,
    clients: clientsZhCN,
    oauth: oauthZhCN,
    blocking: blockingZhCN,
    tokens: tokensZhCN,
    github: githubZhCN,
    orgs: orgsZhCN,
    templates: templatesZhCN,
    props: propsZhCN,
    home: homeZhCN,
    moves: movesZhCN,
    usage: usageZhCN,
    publish: publishZhCN,
    deviceStorage: deviceStorageZhCN,
    pressure: pressureZhCN,
    copyPages: copyPagesZhCN,
    domains: domainsZhCN,
    hosts: hostsZhCN,
    scim: scimZhCN,
    welcome: welcomeZhCN,
    filter: filterZhCN,
    manage: manageZhCN,
    security: securityZhCN,
    storage: storageZhCN,
    storageTarget: storageTargetZhCN,
    siteStorage: siteStorageZhCN,
    bucket: bucketZhCN,
    systemStatus: systemStatusZhCN,
    ipPlaces: ipPlacesZhCN,
    announcements: announcementsZhCN,
    feedbackAdmin: feedbackAdminZhCN,
    safeguards: safeguardsZhCN,
    roles: rolesZhCN,
    reportsAdmin: reportsAdminZhCN,
    moderation: moderationZhCN,
    admin: adminZhCN,
    about: aboutZhCN,
    licenses: licensesZhCN,
    setup: setupZhCN,
  },
}

export type Words = (typeof BAGS)['en-US']
export type TextOf = (w: Words) => string

// The texts of the language of the page.
export const here = () => BAGS[content] as Words

// What a text says in each language.
export const both = (at: TextOf): string[] =>
  (Object.keys(BAGS) as Content[]).map((c) => at(BAGS[c] as Words)).filter(Boolean)

// Other languages' words for a label that is only at hand in the language of the page (a tab's, a section's).
let pairs: Map<string, Set<string>> | null = null
function walk(a: unknown, b: unknown) {
  if (typeof a === 'string' && typeof b === 'string') {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      let set = pairs!.get(x)
      if (!set) pairs!.set(x, (set = new Set()))
      set.add(y)
    }
  } else if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of Object.keys(a)) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
  }
}
export function everyWay(label: string): string[] {
  if (!pairs) {
    pairs = new Map()
    walk(BAGS['en-US'], BAGS['zh-CN'])
  }
  return [label, ...(pairs.get(label) ?? [])]
}
