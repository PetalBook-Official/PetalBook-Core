// What `npm run dev:mock` adds in accounts mode so the administration console has something to show: two more people,
// a group, a plan, a space the administrator only manages, a token and a few audit rows. The tests do not use it (each
// builds the scene it needs).

import type { TenantDomain } from '../../types.ts'
import { DEFAULT_TENANT, makeProvider } from './admin.ts'
import { startRestore } from './archive.ts'
import { emptySpace, type FixtureData } from './model.ts'
import { homeWithProblems } from './home.ts'
import { DEMO_MEMBER } from './people.ts'
import { seedSiteFeedback } from './feedback.ts'

const demoStorage = {
  cache: 'full' as const,
  pinned: false,
  exempt: false,
  kept: false,
  archivedAt: null,
  lastUsed: null,
  cloneBytes: 0,
  indexBytes: 0,
  assetCacheBytes: 0,
  removedBytes: 0,
  assets: 'space' as const,
  remote: null,
  mode: 'server' as const,
  target: '',
}

export function seedAdminDemo(d: FixtureData) {
  // The home has something wrong everywhere to look at (MOCK_HOME=clean in dev/mock.ts takes it away).
  homeWithProblems(d)
  seedSiteFeedback(d.admin.feedback.items)
  const at = '2026-11-20T08:00:00Z'
  const me = d.auth.users[0]
  const carol = { ...DEMO_MEMBER }
  const dave = {
    ...DEMO_MEMBER,
    id: '01FXMEMBR2',
    username: 'dave',
    name: '戴夫',
    email: 'dave@example.test',
    passkeys: 1,
  }
  d.auth.users.push(carol, dave)
  // Sign-ins to look at: the administrator's own on several devices, and Dave's.
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const signin = (id: string, platform: string, os: string, browser: string, version: string, hours: number) => ({
    id,
    client: { platform, os, browser, version, build: '20261220.093000' },
    userAgent: `Mozilla/5.0 (${os}) ${browser || 'PetalBook'}`,
    method: id === 's2' ? 'passkey' : 'password',
    created: ago(hours + 240),
    lastUsed: ago(hours),
  })
  d.admin.people[me.id] = {
    sessions: [
      { ...signin('s0', 'web', 'linux', 'chrome', '', 0), current: true },
      signin('s2', 'desktop', 'windows', '', '1.2.0', 2),
      signin('s3', 'ios', 'ios', '', '1.3.0', 20),
      signin('s4', 'web', 'macos', 'safari', '', 96),
      // One from before the client was kept.
      { id: 's5', userAgent: 'curl/8.5.0', method: 'password', created: at, lastUsed: at },
    ],
    links: [],
    passkeys: [],
  }
  d.admin.people[dave.id] = {
    sessions: [signin('s1', 'desktop', 'macos', '', '1.1.0', 5), signin('s2', 'android', 'android', '', '1.3.0', 30)],
    links: [],
    passkeys: [{ id: 'k1', name: '笔记本电脑', created: at, lastUsed: null, synced: false }],
  }
  d.admin.groups.push({
    id: '01GPDEMO01',
    name: '编辑组',
    description: '可以改共享空间的人',
    source: 'local',
    people: 0,
    admins: 0,
    spaces: 0,
    mappedFrom: [],
    created: at,
    updated: at,
    members: [carol.id],
    adminIds: [],
    spaceRefs: [],
  })
  // A group the signed-in person administers: its people and the spaces it is in.
  d.admin.groups.push({
    id: '01GPDEMO02',
    name: '产品组',
    description: '产品和设计的同事',
    source: 'local',
    people: 0,
    admins: 0,
    spaces: 0,
    mappedFrom: [],
    created: at,
    updated: at,
    members: [me.id, carol.id, dave.id],
    adminIds: [me.id],
    spaceRefs: [
      { id: 'sp-product', name: '产品文档', role: 'editor', permissions: ['read', 'write'] },
      { id: 'sp-design', name: '设计规范', role: 'viewer', permissions: ['read'] },
    ],
  })
  d.admin.plans.push({
    slug: 'team',
    name: '团队版',
    description: '小团队用',
    rules: { 'quota.people': { value: 20, lower: { mode: 'lock' } } },
    tenants: 0,
  })
  // The two providers the sign-in page offers.
  d.admin.providers.push(
    makeProvider(
      {
        slug: 'company',
        kind: 'oidc',
        name: '示例单点登录',
        oidc: { issuer: 'https://sso.example.test', clientId: 'demo', clientSecret: 'x' },
      },
      at,
      1,
    ),
    makeProvider(
      {
        slug: 'campus',
        kind: 'saml',
        name: 'Campus login',
        saml: { metadataUrl: 'https://idp.example.test/metadata' },
      },
      at,
      2,
    ),
  )
  // The campus provider's identity provider lists two signing certificates (a rollover) and a logout service.
  const campus = d.admin.providers.find((p) => p.slug === 'campus')
  if (campus?.saml) {
    campus.saml.idpSloUrl = 'https://idp.example.test/slo'
    campus.saml.idpCertificates = [
      {
        fingerprint: '3f2a9c51d0b7e84a6c1d2e3f405162738495a6b7c8d9e0f1a2b3c4d5e6f70819',
        expires: '2027-03-02T00:00:00Z',
        subject: 'CN=idp.example.test',
      },
      {
        fingerprint: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        expires: '2028-03-02T00:00:00Z',
        subject: 'CN=idp.example.test',
      },
    ]
  }
  const shared = emptySpace({ id: '01SPDEMO01', name: '团队资料', role: '', permissions: [] })
  d.admin.otherSpaces.push(shared)
  d.admin.spaceExtra[shared.info.id] = {
    owner: { id: carol.id, username: carol.username, name: carol.name },
    members: 3,
  }
  // A space that is archived, and one that is being restored (opening the first one starts its restore).
  const archived = emptySpace({ id: '01SPARCH01', name: '2023 研究资料', sync: 'ok' })
  const restoring = emptySpace({ id: '01SPREST01', name: '旅行相册（正在恢复）', sync: 'ok' })
  d.spaces.push(archived, restoring)
  d.admin.spaceExtra[archived.info.id] = {
    owner: { id: me.id, username: me.username, name: me.name },
    storage: { ...demoStorage, cache: 'archived', archivedAt: '2026-10-02T08:00:00Z' },
  }
  d.admin.spaceExtra[restoring.info.id] = {
    owner: { id: me.id, username: me.username, name: me.name },
    storage: { ...demoStorage, cache: 'archived', archivedAt: '2026-09-12T08:00:00Z' },
  }
  startRestore(d, restoring.info.id, Date.now(), 90)
  // Sizes as measured, in more states, so the storage page's charts have something to draw: the spaces above, and a few
  // more, and what the server holds for each person.
  const GB = 1024 ** 3
  const MB = 1024 ** 2
  const mine = { id: me.id, username: me.username, name: me.name }
  d.admin.spaceExtra[shared.info.id] = { ...d.admin.spaceExtra[shared.info.id], sizeBytes: 1.8 * GB, sizeAt: at }
  d.admin.spaceExtra[archived.info.id] = { ...d.admin.spaceExtra[archived.info.id], sizeBytes: 3.2 * GB, sizeAt: at }
  d.admin.spaceExtra[restoring.info.id] = { ...d.admin.spaceExtra[restoring.info.id], sizeBytes: 640 * MB, sizeAt: at }
  for (const [i, [name, bytes, cache]] of (
    [
      ['产品路线图', 2.4 * GB, 'full'],
      ['设计素材库', 5.6 * GB, 'partial'],
      ['Acme roadmap with a rather long name that has to be cut short on a phone', 910 * MB, 'partial'],
      ['读书笔记', 120 * MB, 'local'],
      ['会议记录 2024', 2.9 * GB, 'evicted'],
    ] as const
  ).entries()) {
    const sp = emptySpace({ id: `01SPSIZE0${i}`, name, sync: cache === 'local' ? 'local' : 'ok' })
    d.spaces.push(sp)
    d.admin.spaceExtra[sp.info.id] = {
      owner: mine,
      sizeBytes: bytes,
      sizeAt: at,
      storage: { ...demoStorage, cache },
    }
  }
  d.admin.people[me.id] = { ...(d.admin.people[me.id] ?? { sessions: [], links: [], passkeys: [] }), held: 9.1 * GB }
  d.admin.people[carol.id] = {
    ...(d.admin.people[carol.id] ?? { sessions: [], links: [], passkeys: [] }),
    held: 2.3 * GB,
  }
  d.admin.people[dave.id] = { ...d.admin.people[dave.id], held: 480 * MB }
  d.admin.tokens.push({
    id: '01TKDEMO01',
    needsRemake: false,
    name: '同步脚本',
    prefix: 'pb_demo',
    access: 'read',
    spaces: [],
    tenant: '0000000000',
    created: at,
    expires: null,
    lastUsed: at,
    revoked: null,
    state: 'active',
    owner: { id: carol.id, username: carol.username, name: carol.name },
  })
  // space_viewed and view_as_started are always sensitive on the server (the registry's flag), so the console shows the tone.
  for (const [i, kind] of ['login', 'space_created', 'user_changed', 'space_viewed', 'view_as_started'].entries())
    d.admin.audit.push({
      id: `A0DEMO00${i}`,
      at,
      kind,
      category: kind === 'login' ? 'signins' : kind === 'space_viewed' || kind === 'view_as_started' ? 'data' : 'admin',
      capacity: kind === 'login' ? null : 'site_admin',
      actor: me.id,
      user: carol.id,
      username: carol.username,
      ip: '203.0.113.7',
      sensitive: kind === 'space_viewed' || kind === 'view_as_started',
      detail: {},
    })
  // Rows with an address of each sort: places with long names, the private network, an address not known.
  const addresses = [
    '198.51.100.20',
    '198.51.100.45',
    '192.0.2.10',
    '2001:db8::17',
    '203.0.113.80',
    '192.168.1.20',
    '203.0.113.201',
  ]
  for (let i = 0; i < 28; i++)
    d.admin.audit.push({
      id: `A0DEMOIP${i}`,
      at,
      kind: i % 3 === 0 ? 'login_failed' : 'login',
      category: i % 3 === 0 ? 'security' : 'signins',
      capacity: null,
      actor: null,
      user: carol.id,
      username: carol.username,
      ip: addresses[i % addresses.length],
      sensitive: false,
      detail: { method: 'password' },
    })
  // The default tenant's email domains, one in each state; acme.example's record is published, so "Check now" finds it.
  const day = 86_400_000
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const t0 = Date.parse(at)
  const base = (key: string, display = key): TenantDomain => ({
    domain: key,
    display,
    mixedScript: false,
    state: 'unverified',
    verifiedAt: null,
    missingSince: null,
    lapsedAt: null,
    checkedAt: null,
    nextCheckAt: null,
    codeExpires: iso(t0 + 7 * day),
    codeExpired: false,
    lastCheck: null,
    nextCheckAllowedAt: null,
    restrictOrgs: false,
    provider: null,
    join: 'off',
    recordName: `_petalbook.${key}`,
    code: null,
    records: null,
    created: at,
  })
  const found = { at, by: 'daily' as const, result: 'found' as const, via: 'txt' as const, seen: [], error: '' }
  d.admin.domains[DEFAULT_TENANT] = [
    {
      ...base('acme.example'),
      state: 'verified',
      verifiedAt: at,
      checkedAt: at,
      nextCheckAt: iso(t0 + day),
      lastCheck: found,
      restrictOrgs: true,
      join: 'request',
    },
    {
      ...base('xn--bcher-kva.example', 'bücher.example'),
      state: 'missing',
      verifiedAt: at,
      missingSince: at,
      checkedAt: at,
      nextCheckAt: iso(t0 + day),
      lastCheck: { ...found, result: 'missing', via: '' },
    },
    {
      ...base('old-brand.example'),
      state: 'lapsed',
      lapsedAt: at,
      codeExpired: true,
      lastCheck: { ...found, result: 'wrong_value', via: '', seen: ['petalbook-verify=an-old-code-from-last-year'] },
    },
    {
      ...base('xn--pple-store-yqi.example', 'аpple-store.example'),
      mixedScript: true,
      state: 'verified',
      verifiedAt: at,
      checkedAt: at,
      nextCheckAt: iso(t0 + day),
      lastCheck: found,
    },
    { ...base('a-rather-long-subdomain-name.engineering.example-company.co.uk') },
  ]
  // People who signed up with an address on acme.example and asked to join (3.6 d5): two wait, one was approved.
  const joiner = (id: string, local: string, name: string, ago: number) => ({
    id,
    username: '',
    name,
    email: `${local}@acme.example`,
    domain: 'acme.example',
    state: 'pending' as const,
    created: iso(t0 - ago * day),
    expires: iso(t0 + (30 - ago) * day),
    decidedAt: null,
    decidedBy: null,
    user: null,
  })
  d.admin.joinRequests[DEFAULT_TENANT] = [
    joiner('01JRDEMO01', 'li.wei', '李伟', 1),
    joiner('01JRDEMO02', 'margaret.oconnor-whitfield', 'Margaret O’Connor-Whitfield', 3),
    {
      ...joiner('01JRDEMO03', 'sam', 'Sam', 6),
      username: 'sam-48213',
      state: 'approved',
      decidedAt: iso(t0 - 5 * day),
      decidedBy: { id: me.id, name: me.name },
      user: '01JUDEMO03',
    },
  ]
  // The default tenant's own single sign-on (3.6 d3): one provider, acme.example routed to it.
  d.admin.providers.push(
    makeProvider(
      {
        slug: 'default-entra',
        kind: 'oidc',
        owner: DEFAULT_TENANT,
        name: 'Acme Entra ID（员工账号）',
        oidc: {
          issuer: 'https://login.microsoftonline.com/0a1b2c3d-4e5f-6789-abcd-ef0123456789/v2.0',
          clientId: 'demo',
          clientSecret: 'x',
        },
        groups: { allow: ['staff'] },
      },
      at,
      3,
      '01SSDEMO01',
    ),
  )
  d.admin.domains[DEFAULT_TENANT][0].provider = '01SSDEMO01'
  d.admin.siteHost = 'notes.example.test'
  d.admin.publishedDomains.push('acme.example', 'a-rather-long-subdomain-name.engineering.example-company.co.uk')
}
