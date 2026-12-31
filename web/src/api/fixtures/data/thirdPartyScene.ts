// Connected apps and API tokens to look at (the dev mock's MOCK_THIRD_PARTY): the person's own, other people's for the
// administrators, a consent request, and the notices somebody whose apps were disconnected gets.

import type { AdminGrant, AccessLevel, Grant } from '../../types.ts'
import { addNotification, approveApp, withAuthorizationServer } from './area.ts'
import type { FixtureData } from './model.ts'
import { addPerson } from './scenes.ts'

const HOME = '0000000000'
const at = (day: number) => `2026-12-${String(1 + (day % 28)).padStart(2, '0')}T09:30:00Z`
const CLIENTS: [app: string, name: string][] = [
  ['assistant.example.com', 'Assistant'],
  ['writer.example.com', 'Writing aid'],
  ['@local', 'Desktop notes helper'],
  ['notes-helper.example', 'Notes helper'],
  ['research.example.test', 'A research assistant with a very long name that has to wrap on a narrow screen'],
]

// `flags`: `many` (more than a hundred of everything), `limited` (the site allows less), `off`, `refused` (the app of
// the consent request is not allowed).
export function seedThirdParty(d: FixtureData, flags: string[]) {
  const many = flags.includes('many')
  const set = (key: string, value: unknown) => {
    d.admin.settings.find((s) => s.key === key)!.site.value = value as never
  }
  withAuthorizationServer(d)
  const spaces = d.spaces.slice(0, 3).map((s) => s.info)

  // The person's own.
  const own = (app: string, name: string, extra: Partial<Grant> = {}) => {
    approveApp(d, name)
    Object.assign(d.area.account.grants!.at(-1)!, { app, lastUsed: at(d.area.account.grants!.length), ...extra })
  }
  const on = (n: number, effective: AccessLevel = 'write') =>
    spaces.slice(0, n).map((s) => ({ id: s.id, name: s.name, effective }))
  own('assistant.example.com', 'Assistant', { spaces: on(3) })
  own('writer.example.com', 'Writing aid', { effective: 'read', reason: 'role', spaces: on(2, 'read') })
  own('@local', 'Desktop notes helper', { access: 'read', effective: 'read', spaces: on(1, 'read') })
  if (many) for (let i = 1; i <= 120; i++) own(`app${i}.example.test`, `Assistant ${i}`, { spaces: on(1) })

  // Other people's: what the administrators and the managers of a space see.
  const person = (i: number) =>
    d.auth.users.find((u) => u.username === `member${i}`) ?? addPerson(d, `member${i}`, { name: `Member ${i + 1}` })
  const grant = (app: string, name: string, who: number) => {
    const user = person(who)
    const g: AdminGrant = {
      id: `01GR${String(d.admin.grants.length + 1).padStart(6, '0')}`,
      client: { name, id: app === '@local' ? 'pbc_local' : `https://${app}/` },
      app,
      tenant: HOME,
      needsRemake: false,
      access: who % 3 ? 'write' : 'read',
      effective: who % 3 ? 'write' : 'read',
      reason: null,
      ends: null,
      spaces: on(1),
      created: at(who),
      lastUsed: who % 5 ? at(who + 3) : null,
      owner: { id: user.id, username: user.username, name: user.name },
    }
    d.admin.grants.push(g)
  }
  const counts = many ? [130, 40, 12, 5, 2] : [12, 7, 3, 1, 1]
  CLIENTS.forEach(([app, name], i) => {
    for (let n = 0; n < counts[i]!; n++) grant(app, name, n)
  })
  if (many) for (let i = 1; i <= 125; i++) grant(`app${i}.example.test`, `Assistant ${i}`, i % 20)

  for (let n = 0; n < (many ? 130 : 7); n++) {
    const user = person(n % 40)
    d.admin.tokens.push({
      id: `01TK${String(d.admin.tokens.length + 1).padStart(6, '0')}`,
      name: n % 2 ? `backup script ${n}` : `editor ${n}`,
      prefix: 'pb_abc',
      needsRemake: false,
      access: n % 3 ? 'read' : 'write',
      spaces: spaces.slice(0, 1).map((s) => ({ id: s.id, name: s.name })),
      tenant: HOME,
      created: at(n),
      expires: n % 4 ? '2027-03-01T00:00:00Z' : null,
      lastUsed: n % 5 ? at(n + 2) : null,
      revoked: null,
      state: 'active',
      owner: { id: user.id, username: user.username, name: user.name },
    })
  }

  // An organization's, where there is one.
  const org = d.admin.tenants.find((t) => t.slug === 'acme')
  if (org)
    for (let n = 0; n < 3; n++) {
      grant('assistant.example.com', 'Assistant', n)
      d.admin.grants.at(-1)!.tenant = org.id
    }

  set('thirdParty.apps', { mode: 'any', allow: [], block: ['unwanted.example'] })
  if (many)
    set('thirdParty.apps', {
      mode: 'listed',
      allow: ['assistant.example.com', '@local', ...Array.from({ length: 118 }, (_, i) => `app${i + 1}.example.test`)],
      block: Array.from({ length: 110 }, (_, i) => `blocked${i + 1}.example`),
    })
  if (flags.includes('limited')) {
    set('thirdParty.access', 'read')
    set('tokens.access', 'read')
    set('thirdParty.maxDays', 90)
    set('tokens.maxDays', 365)
    set('thirdParty.apps', {
      mode: 'listed',
      allow: ['assistant.example.com', 'writer.example.com', '@local', 'client.example'],
      block: ['unwanted.example'],
    })
  }
  if (flags.includes('read')) {
    set('thirdParty.access', 'read')
    set('tokens.access', 'read')
  }
  if (flags.includes('listed'))
    set('thirdParty.apps', { mode: 'listed', allow: ['assistant.example.com', 'writer.example.com'], block: [] })
  if (flags.includes('off')) set('thirdParty.access', 'off')
  if (flags.includes('refused')) set('thirdParty.apps', { mode: 'any', allow: [], block: ['client.example'] })
  for (const key of ['thirdParty.access', 'tokens.access'] as const)
    d.features[key] = d.admin.settings.find((s) => s.key === key)!.site.value !== 'off'

  d.auth.consents.dev = {
    client: { name: 'Notes helper', id: 'https://client.example/', host: 'client.example' },
    redirectHost: 'client.example',
    punycode: false,
    scopes: ['read', 'write'],
    spaces: d.spaces.map((s) => ({
      id: s.info.id,
      name: s.info.name,
      permissions: s.info.permissions,
      personal: s.info.personal,
      canExport: s.info.canExport !== false,
    })),
    user: { id: d.auth.users[0]!.id, name: d.auth.users[0]!.name },
  }

  const gone = { by: 'admin', apps: ['assistant.example.com', '@local'], tokens: 0, blocked: false }
  addNotification(d, 'app_disconnected', HOME, gone)
  addNotification(d, 'app_disconnected', HOME, { by: 'admin', apps: [], tokens: 2, blocked: false })
  addNotification(d, 'app_disconnected', spaces[0]!.id, {
    by: 'space',
    apps: ['writer.example.com'],
    tokens: 0,
    blocked: false,
    space: spaces[0]!.name,
  })
}
