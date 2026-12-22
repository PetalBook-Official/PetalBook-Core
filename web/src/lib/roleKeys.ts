// The keys a custom role may hold, from the server's registry (api/generated/registries.json) and their words
// (i18n/roles): grouped by area for the role editor's checklist. A key that only the built-in administrator holds is not
// offered; a key behind a feature the organization lacks is offered disabled, with the feature's name.

import registries from '../api/generated/registries.json' with { type: 'json' }
import type { Permission } from '@/api/types'
import { featureName } from '@/i18n/featureNames'
import { tr } from '@/i18n/roles'

export type KeyArea = keyof typeof tr.editor.areas

// Which area of the checklist a key is in. A key the table does not know goes to "other", so a new key of the server is
// offered (with the server's own description) before this file hears of it.
const AREA: Record<string, KeyArea> = {
  'tenant.users.read': 'people',
  'tenant.users.manage': 'people',
  'tenant.users.delete': 'people',
  'tenant.users.viewAs': 'people',
  'tenant.invites.manage': 'people',
  'tenant.tokens.read': 'security',
  'tenant.tokens.revoke': 'security',
  'tenant.groups.read': 'groups',
  'tenant.groups.manage': 'groups',
  'tenant.spaces.create': 'spaces',
  'tenant.spaces.read': 'spaces',
  'tenant.spaces.manage': 'spaces',
  'tenant.spaces.takeover': 'spaces',
  'tenant.spaces.delete': 'spaces',
  'tenant.data.view': 'data',
  'tenant.data.export': 'data',
  'tenant.storage.read': 'data',
  'tenant.storage.manage': 'data',
  'tenant.recycle.read': 'data',
  'tenant.recycle.restore': 'data',
  'tenant.bulk.run': 'data',
  'tenant.usage.read': 'data',
  'tenant.feedback.read': 'data',
  'tenant.reports.manage': 'data',
  'tenant.audit.read': 'audit',
  'tenant.captcha.manage': 'security',
  'tenant.signin.manage': 'security',
  'tenant.roles.manage': 'security',
  'tenant.mail.manage': 'settings',
  'tenant.domains.manage': 'settings',
  'tenant.settings.read': 'settings',
  'tenant.settings.write': 'settings',
  'tenant.permissions.read': 'settings',
  'tenant.github.manage': 'settings',
  'tenant.daily.manage': 'settings',
}
const AREAS: readonly KeyArea[] = ['people', 'groups', 'spaces', 'data', 'audit', 'security', 'settings', 'other']

export interface KeyInfo {
  name: string
  // The feature the key needs ("" for none).
  feature: string
  // The short words for the key, and a longer sentence on what it allows.
  label: string
  text: string
}
export interface KeyGroup {
  area: KeyArea
  label: string
  keys: KeyInfo[]
}

const TEXTS = tr.keyText as Record<string, string>
const LABELS = tr.keyLabel as Record<string, string>

// The organization keys a custom role may hold, grouped by area in the registry's order.
export function grantableGroups(): KeyGroup[] {
  return groupedKeys((p) => !p.builtInOnly)
}

// The organization keys that `include` admits, grouped by area in the registry's order.
function groupedKeys(include: (p: (typeof registries.permissions)[number]) => boolean): KeyGroup[] {
  const by = new Map<KeyArea, KeyInfo[]>()
  for (const p of registries.permissions) {
    if (p.scope !== 'tenant' || !include(p)) continue
    const area = AREA[p.name] ?? 'other'
    const list = by.get(area) ?? []
    list.push({
      name: p.name,
      feature: p.feature,
      label: LABELS[p.name] ?? TEXTS[p.name] ?? p.description,
      text: TEXTS[p.name] ?? p.description,
    })
    by.set(area, list)
  }
  return AREAS.filter((a) => by.has(a)).map((area) => ({ area, label: tr.editor.areas[area], keys: by.get(area)! }))
}

// The given organization keys (a built-in role's), grouped by area.
export function groupKeys(names: readonly string[]): KeyGroup[] {
  const set = new Set(names)
  return groupedKeys((p) => set.has(p.name))
}

// The grantable organization keys' names.
export const grantableKeys = (): string[] => grantableGroups().flatMap((g) => g.keys.map((k) => k.name))

// The words for any organization key (a built-in role's list shows keys a custom role may not hold).
export function keyText(name: string): string {
  return TEXTS[name] ?? registries.permissions.find((p) => p.name === name)?.description ?? name
}

// What a feature is called, for the reason a key is disabled.
export const featureLabel = (feature: string): string => featureName(feature) ?? feature

// The four permissions of a space role, with the key each is held as.
export const SPACE_KEYS: readonly { key: string; permission: Permission }[] = [
  { key: 'space.read', permission: 'read' },
  { key: 'space.write', permission: 'write' },
  { key: 'space.members.manage', permission: 'members' },
  { key: 'space.manage', permission: 'manage' },
]
