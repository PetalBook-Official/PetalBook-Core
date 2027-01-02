// The platforms a space can be stored on: what a person sees of them and the accounts and repositories they can
// choose (their own side), and the administrators' side: the GitHub App, its installations and the hosts with an OAuth
// application. The handlers read and write the stored records and know nothing of any platform's rules: a name
// taken, a refused key, a missing permission, a host that cannot be reached are what a test says with `fx.fail`.

import type {
  AdminGitHub,
  AdminProviderRow,
  ConnectionOwner,
  GitHubInstallation,
  GitHubManifestStart,
} from '../../types.ts'
import { forgeProvider } from '../data/connections.ts'
import { actingTenant, HOME_ID } from '../places.ts'
import { find, paged, reply, Refusal, remove, rfc3339, type Ctx, type Route } from '../kit.ts'

const conn = (c: Ctx) => c.data.area.connections
const providerOf = (c: Ctx) => find(conn(c).providers, (p) => p.id === c.params.provider, 'the provider')
// The installations of one kind of owner (the fixtures have one person and one organization); another owner's is
// not found.
const owned = (c: Ctx, kind: GitHubInstallation['owner']['kind']) =>
  conn(c).installations.filter((i) => i.owner.kind === kind)
const ownedOne = (c: Ctx, kind: GitHubInstallation['owner']['kind']) =>
  find(owned(c, kind), (i) => String(i.id) === c.params.id, 'the installation')

// The accounts a repository can be made in. On GitHub a request that acts in an organization is offered only that
// organization's installation, as its new spaces are the organization's (docs/api.md, "GET
// /api/account/links/github/owners"); the personal home, the person's own.
function ownersOf(c: Ctx): ConnectionOwner[] {
  const own = conn(c).owners[c.params.provider] ?? []
  const tenant = actingTenant(c)
  if (tenant === HOME_ID || conn(c).providers.find((p) => p.id === c.params.provider)?.type !== 'github') return own
  const login = c.data.admin.tenants.find((t) => t.id === tenant)!.slug
  return [{ login, type: 'Organization', via: 'app', installationId: 7001, needsInstall: false }]
}

const who = (id: string, label: string, baseUrl: string) => ({ id, label, baseUrl, scope: 'site' as const })

function githubView(c: Ctx): AdminGitHub {
  const g = conn(c).github
  return (
    g ?? {
      ...who('github', 'GitHub', 'https://github.com'),
      configured: false,
      callbackUrl: 'https://notes.example.test/api/account/links/github/callback',
      signinCallbackUrl: 'https://notes.example.test/api/auth/github/github/callback',
      webhookUrl: 'https://notes.example.test/api/github/webhook',
    }
  )
}

function rows(c: Ctx): AdminProviderRow[] {
  const a = conn(c)
  const out: AdminProviderRow[] = []
  if (a.github)
    out.push({
      id: 'github',
      type: 'github',
      name: 'GitHub',
      host: 'github.com',
      configured: true,
      partialSync: 'yes',
      connections: a.github.authorizations,
      spaces: a.github.spaces,
    })
  for (const g of a.ghMore)
    out.push({
      id: g.id,
      type: 'github',
      name: g.label,
      host: new URL(g.baseUrl).host,
      configured: g.configured,
      partialSync: 'yes',
      connections: g.authorizations,
      spaces: g.spaces,
    })
  for (const f of a.forges)
    out.push({
      id: f.id,
      type: f.type,
      name: f.name,
      host: f.host,
      configured: f.configured,
      partialSync: f.partialSync,
      connections: f.connections,
      spaces: f.spaces,
    })
  return out
}

export const connectionRoutes: Route[] = [
  // --- the person's side (the list and the start are the account's: routes/account.ts) ---
  [
    'DELETE',
    '/api/account/leftovers/:provider/:repo',
    (c) => {
      const p = providerOf(c)
      p.leftovers = p.leftovers.filter((l) => String(l.repoId) !== c.params.repo)
    },
  ],
  ['GET', '/api/account/links/:provider/owners', (c) => paged(ownersOf(c), c.query)],
  [
    'GET',
    '/api/account/links/:provider/repos',
    (c) => {
      const which = c.query.get('installation') ?? 'mine'
      return paged(conn(c).repos[`${c.params.provider}:${which}`] ?? [], c.query)
    },
  ],

  // --- the administrators: the GitHub App ---
  ['GET', '/api/admin/providers/github', (c) => githubView(c)],
  [
    'PUT',
    '/api/admin/providers/github',
    (c): AdminGitHub => {
      const a = conn(c)
      const cur = a.github
      const b = c.body
      const next = {
        ...who('github', 'GitHub', 'https://github.com'),
        configured: true as const,
        appId: String(b.appId ?? cur?.appId ?? ''),
        clientId: String(b.clientId ?? cur?.clientId ?? ''),
        slug: cur?.slug ?? 'petalbook-notes',
        name: cur?.name ?? 'PetalBook Notes',
        owner: cur?.owner ?? '',
        htmlUrl: cur?.htmlUrl ?? 'https://github.com/apps/petalbook-notes',
        installUrl: cur?.installUrl ?? 'https://github.com/apps/petalbook-notes/installations/new',
        privateKey: b.privateKey
          ? { set: true, fingerprint: 'SHA256:fixtureFingerprint0123456789abcdefghijklmnopq' }
          : (cur?.privateKey ?? { set: false, fingerprint: '' }),
        clientSecret: { set: b.clientSecret ? true : (cur?.clientSecret.set ?? false) },
        webhookSecret: { set: b.webhookSecret ? true : (cur?.webhookSecret.set ?? false) },
        webhookUrl: cur?.webhookUrl ?? 'https://notes.example.test/api/github/webhook',
        callbackUrl: cur?.callbackUrl ?? 'https://notes.example.test/api/account/links/github/callback',
        signinCallbackUrl: cur?.signinCallbackUrl ?? 'https://notes.example.test/api/auth/github/github/callback',
        permissions: cur?.permissions ?? {},
        missing: cur?.missing ?? [],
        userAuthorization: String(b.clientId ?? cur?.clientId ?? '') !== '',
        checked: rfc3339(c.now()),
        spaces: cur?.spaces ?? 0,
        authorizations: cur?.authorizations ?? 0,
        gaps: cur?.gaps ?? [],
        anyAccount: cur?.anyAccount ?? null,
        // An App id with "nopush" in it plays an App that GitHub does not send push events for.
        ...(/nopush/.test(String(b.appId ?? ''))
          ? { events: [], pushEvents: false }
          : { events: cur?.events ?? ['push'], pushEvents: cur?.pushEvents ?? true }),
      }
      a.github = next
      return next
    },
  ],
  [
    'DELETE',
    '/api/admin/providers/github',
    (c) => {
      conn(c).github = null
      conn(c).installations = []
      conn(c).pendingClaims = []
    },
  ],
  [
    'POST',
    '/api/admin/providers/github/check',
    (c): AdminGitHub => {
      const g = conn(c).github
      if (!g) throw new Refusal(409, 'provider_not_configured', 'no App is set up')
      Object.assign(g, conn(c).githubSide, { checked: rfc3339(c.now()) })
      return g
    },
  ],
  [
    'POST',
    '/api/admin/providers/github/manifest',
    (c): GitHubManifestStart => {
      const org = typeof c.body.organization === 'string' ? c.body.organization : ''
      const base = 'https://notes.example.test/api/providers/github'
      return {
        url: `https://github.com${org ? `/organizations/${org}` : ''}/settings/apps/new?state=fixture`,
        manifest: { name: 'PetalBook', url: 'https://notes.example.test', redirect_url: `${base}/manifest/callback` },
      }
    },
  ],
  [
    'POST',
    '/api/admin/providers/github/manifest/retry',
    (c): AdminGitHub => {
      const g = conn(c).github
      if (!g) throw new Refusal(404, 'not_found', 'nothing was kept')
      return g
    },
  ],
  // --- the person's own GitHub installations ---
  [
    'POST',
    '/api/account/github/install',
    () => ({ url: 'https://github.com/apps/petalbook-notes/installations/new?state=fixture' }),
  ],
  ['GET', '/api/account/github/installations', (c) => ({ items: owned(c, 'person'), pending: [] })],
  [
    'GET',
    '/api/account/github/installations/:id/spaces',
    (c) => {
      const i = ownedOne(c, 'person')
      const items = conn(c).installationSpaces[i.id] ?? []
      return { items, total: items.length }
    },
  ],
  [
    'GET',
    '/api/account/github/installations/:id/repos',
    (c) => paged(conn(c).repos[`github:${ownedOne(c, 'person').id}`] ?? [], c.query),
  ],
  [
    'DELETE',
    '/api/account/github/installations/:id',
    (c) => {
      const a = conn(c)
      const i = ownedOne(c, 'person')
      remove(a.installations, i)
      const n = (a.installationSpaces[i.id] ?? []).length
      delete a.installationSpaces[i.id]
      return { spaces: n }
    },
  ],
  // --- the organization's own GitHub installations ---
  [
    'POST',
    '/api/admin/github/install',
    () => ({ url: 'https://github.com/apps/petalbook-notes/installations/new?state=fixture' }),
  ],
  [
    'GET',
    '/api/admin/github/installations',
    (c) => ({ items: owned(c, 'organization'), pending: conn(c).pendingClaims }),
  ],
  [
    'GET',
    '/api/admin/github/installations/:id/spaces',
    (c) => {
      const i = ownedOne(c, 'organization')
      const items = conn(c).installationSpaces[i.id] ?? []
      return { items, total: items.length }
    },
  ],
  [
    'GET',
    '/api/admin/github/installations/:id/repos',
    (c) => paged(conn(c).repos[`github:${ownedOne(c, 'organization').id}`] ?? [], c.query),
  ],
  [
    'DELETE',
    '/api/admin/github/installations/:id',
    (c) => {
      const a = conn(c)
      const i = ownedOne(c, 'organization')
      remove(a.installations, i)
      const n = (a.installationSpaces[i.id] ?? []).length
      delete a.installationSpaces[i.id]
      return { spaces: n }
    },
  ],

  // --- further GitHub providers of the site (the list and the read are routes/admin.ts's, with the forges') ---
  ['PUT', '/api/admin/providers/:id', (c) => putGitHub(c, conn(c).ghMore, c.params.id, 'site')],
  ['POST', '/api/admin/providers/:id/manifest', (c) => manifestOf(c, conn(c).ghMore)],
  [
    'POST',
    '/api/admin/providers/:id/manifest/retry',
    (c) => find(conn(c).ghMore, (g) => g.id === c.params.id, 'the provider'),
  ],
  // --- the organization's own GitHub providers ---
  [
    'GET',
    '/api/admin/github/providers',
    (c) => ({
      providers: [
        ...conn(c)
          .providers.filter((p) => p.type === 'github' && p.owner === 'site')
          .map((p) => ({
            id: p.id,
            label: p.name,
            baseUrl: `https://${p.host}`,
            host: p.host,
            scope: 'site' as const,
            configured: p.configured,
            installUrl: p.app?.installUrl ?? '',
          })),
        ...conn(c).orgGh.map((g) => ({ ...g, host: new URL(g.baseUrl).host })),
      ],
      own: conn(c).ownGithub,
    }),
  ],
  [
    'POST',
    '/api/admin/github/providers',
    (c) => {
      if (!conn(c).ownGithub) throw new Refusal(403, 'feature_off', 'features.ownGithub is off')
      return reply(201, createGitHub(c, conn(c).orgGh, 'organization'))
    },
  ],
  ['GET', '/api/admin/github/providers/:id', (c) => find(conn(c).orgGh, (g) => g.id === c.params.id, 'the provider')],
  [
    'PUT',
    '/api/admin/github/providers/:id',
    (c) => {
      if (!conn(c).ownGithub) throw new Refusal(403, 'feature_off', 'features.ownGithub is off')
      return putGitHub(c, conn(c).orgGh, c.params.id, 'organization')
    },
  ],
  [
    'DELETE',
    '/api/admin/github/providers/:id',
    (c) => {
      const a = conn(c)
      remove(
        a.orgGh,
        find(a.orgGh, (g) => g.id === c.params.id, 'the provider'),
      )
    },
  ],
  [
    'POST',
    '/api/admin/github/providers/:id/check',
    (c) => find(conn(c).orgGh, (g) => g.id === c.params.id, 'the provider'),
  ],
  ['POST', '/api/admin/github/providers/:id/manifest', (c) => manifestOf(c, conn(c).orgGh)],
  [
    'POST',
    '/api/admin/github/providers/:id/manifest/retry',
    (c) => find(conn(c).orgGh, (g) => g.id === c.params.id, 'the provider'),
  ],
  // --- connecting GitHub with a code ---
  [
    'POST',
    '/api/connections/:provider/device',
    (c) => {
      providerOf(c)
      conn(c).devices[c.params.provider] = { polls: 0 }
      return {
        userCode: 'WDJB-MJHT',
        verificationUri: conn(c).deviceUri ?? 'https://github.com/login/device',
        interval: 5,
        expiresIn: 900,
      }
    },
  ],
  [
    'POST',
    '/api/connections/:provider/device/poll',
    (c) => {
      const p = providerOf(c)
      const d = conn(c).devices[c.params.provider]
      if (!d) throw new Refusal(410, 'device_flow_expired', 'there is no sign-in waiting')
      // The first poll finds GitHub still waiting; the second the approval.
      if (d.polls++ === 0)
        return reply(202, { error: 'device_flow_pending', message: 'Waiting for the approval on GitHub.', interval: 5 })
      delete conn(c).devices[c.params.provider]
      p.connection = { login: 'tang-gh', accountId: '5001', state: 'ok', connected: rfc3339(c.now()), spaces: 0 }
      return { connected: true, connection: p.connection }
    },
  ],
]

// --- the administrators: the hosts with an OAuth application (the routes are the one list of providers: routes/admin.ts) ---

// The hosts as the repository side of the list of providers says them.
export function repoItems(c: Ctx) {
  return rows(c).map((r) => ({
    id: r.id,
    slug: r.id,
    kind: r.type,
    type: r.type,
    name: r.name,
    owner: 'site' as const,
    enabled: true,
    signin: false,
    repos: r.configured,
    host: r.host,
    configured: r.configured,
    partialSync: r.partialSync,
    connections: r.connections,
    spaces: r.spaces,
  }))
}

export const isForge = (c: Ctx, id: string) => conn(c).forges.some((f) => f.id === id)

export function forgeCreate(c: Ctx) {
  const a = conn(c)
  const b = c.body
  const host = String(b.host ?? '')
  const type = String(b.type ?? b.kind ?? 'gitlab')
  const id = String(b.id ?? b.slug ?? '')
  const f = {
    id,
    type,
    host,
    name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : host,
    owner: 'site' as const,
    configured: true,
    clientId: String(b.clientId ?? ''),
    hasSecret: true,
    callbackUrl: `https://notes.example.test/api/account/links/${id}/callback`,
    scopes: type === 'gitlab' ? ['api'] : [],
    userAuthorization: true,
    version: type === 'gitlab' ? '' : '1.22.0',
    checked: rfc3339(c.now()),
    partialSync: 'unknown' as const,
    connections: 0,
    spaces: 0,
    updated: rfc3339(c.now()),
  }
  a.forges.push(f)
  a.providers.push(forgeProvider(f))
  return reply(201, f)
}

export const forgeGet = (c: Ctx) => find(conn(c).forges, (f) => f.id === c.params.id, 'the host')

export function forgePatch(c: Ctx) {
  const a = conn(c)
  const f = find(a.forges, (x) => x.id === c.params.id, 'the host')
  if (typeof c.body.name === 'string' && c.body.name.trim()) f.name = c.body.name.trim()
  if (typeof c.body.clientId === 'string' && c.body.clientId) f.clientId = c.body.clientId
  if (typeof c.body.clientSecret === 'string' && c.body.clientSecret) f.hasSecret = true
  f.updated = rfc3339(c.now())
  const p = a.providers.find((x) => x.id === f.id)
  if (p) p.name = f.name
  return f
}

export function forgeCheck(c: Ctx) {
  const f = find(conn(c).forges, (x) => x.id === c.params.id, 'the host')
  f.checked = rfc3339(c.now())
  return f
}

export function forgeDelete(c: Ctx) {
  const a = conn(c)
  remove(
    a.forges,
    find(a.forges, (x) => x.id === c.params.id, 'the host'),
  )
  a.providers = a.providers.filter((p) => p.id !== c.params.id)
}

// --- further GitHub providers ---

type GitHubSet = Extract<AdminGitHub, { configured: true }>

function createGitHub(c: Ctx, into: GitHubSet[], scope: 'site' | 'organization'): GitHubSet {
  const a = conn(c)
  const b = c.body
  const id = String(b.id ?? '')
  const base = String(b.baseUrl ?? '')
  if (!/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(id) || id === 'github' || id === 'git' || id.startsWith('t-'))
    throw new Refusal(400, 'invalid', 'The id is 1 to 40 lowercase letters, digits and dashes.')
  let host: string
  try {
    const u = new URL(base)
    if (u.protocol !== 'https:' || u.pathname !== '/') throw new Error('base')
    host = u.host
  } catch {
    throw new Refusal(400, 'invalid', 'The base URL is https://host.', { reason: 'base_url_invalid' })
  }
  if (/^(10\.|127\.|192\.168\.|localhost)/.test(host))
    throw new Refusal(400, 'invalid', 'Not a public address.', { reason: 'host_not_public' })
  if ([...a.ghMore, ...a.orgGh].some((g) => g.id === id) || a.providers.some((p) => p.id === id))
    throw new Refusal(409, 'exists', 'A provider with this id exists already.')
  const g: GitHubSet = {
    id,
    label: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : `GitHub (${host})`,
    baseUrl: base,
    scope,
    ...(scope === 'organization' ? { ownerTenant: '0000000001' } : {}),
    configured: true,
    appId: '',
    clientId: '',
    name: '',
    slug: '',
    htmlUrl: '',
    installUrl: '',
    owner: '',
    privateKey: { set: false, fingerprint: '' },
    clientSecret: { set: false },
    webhookSecret: { set: false },
    webhookUrl: `https://notes.example.test/api/github/${id}/webhook`,
    callbackUrl: `https://notes.example.test/api/account/links/${id}/callback`,
    signinCallbackUrl: `https://notes.example.test/api/auth/github/${id}/callback`,
    permissions: {},
    missing: [],
    userAuthorization: false,
    checked: rfc3339(c.now()),
    spaces: 0,
    authorizations: 0,
    gaps: [],
    anyAccount: null,
    events: [],
    pushEvents: false,
  }
  into.push(g)
  if (scope === 'site')
    a.providers.push({
      id,
      type: 'github',
      host,
      name: g.label,
      owner: 'site',
      capabilities: {
        createRepo: true,
        installations: true,
        connectAccount: true,
        storageTarget: true,
        partialSync: 'yes',
      },
      configured: false,
      app: null,
      userAuthorization: false,
      connection: null,
      leftovers: [],
    })
  return g
}

function putGitHub(c: Ctx, from: GitHubSet[], id: string, scope: 'site' | 'organization'): GitHubSet {
  const g = find(from, (x) => x.id === id, 'the provider')
  const b = c.body
  if (typeof b.appId === 'string' && b.appId) g.appId = b.appId
  if (typeof b.clientId === 'string') g.clientId = b.clientId
  if (b.privateKey) g.privateKey = { set: true, fingerprint: 'SHA256:fixtureFingerprint0123456789abcdefghijklmnopq' }
  if (b.clientSecret) g.clientSecret = { set: true }
  if (b.webhookSecret) g.webhookSecret = { set: true }
  g.userAuthorization = g.clientId !== ''
  g.checked = rfc3339(c.now())
  if (scope === 'site') {
    const p = conn(c).providers.find((x) => x.id === id)
    if (p) p.configured = g.appId !== ''
  }
  return g
}

function manifestOf(c: Ctx, from: GitHubSet[]): GitHubManifestStart {
  const g = find(from, (x) => x.id === c.params.id, 'the provider')
  const org = typeof c.body.organization === 'string' ? c.body.organization : ''
  return {
    url: `${g.baseUrl}${org ? `/organizations/${org}` : ''}/settings/apps/new?state=fixture`,
    manifest: {
      name: 'PetalBook',
      url: 'https://notes.example.test',
      redirect_url: `https://notes.example.test/api/providers/${g.id}/manifest/callback`,
    },
  }
}

export const isGitHubMore = (c: Ctx, id: string) => conn(c).ghMore.some((g) => g.id === id)
export const gitHubMoreGet = (c: Ctx) => find(conn(c).ghMore, (g) => g.id === c.params.id, 'the provider')
export function gitHubMoreCreate(c: Ctx) {
  return reply(201, createGitHub(c, conn(c).ghMore, 'site'))
}
export function gitHubMoreDelete(c: Ctx) {
  const a = conn(c)
  remove(
    a.ghMore,
    find(a.ghMore, (g) => g.id === c.params.id, 'the provider'),
  )
  a.providers = a.providers.filter((p) => p.id !== c.params.id)
}
