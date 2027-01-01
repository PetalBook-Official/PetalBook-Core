// The calls that check the administration routes against the recorded shapes (shapes.test.ts): each route called the
// way the console calls it, on data that has something in it. The seed is added to the server first.

import { announcement, sentAnnouncement } from './data/announcements'
import { sceneOfConnect } from './data/connect.ts'
import { sharedSpace } from './data/model.ts'
import type { FixtureServer } from './server.ts'
import { newDomain } from './routes/admin.ts'
import { makeProvider } from './data/admin.ts'
import { seedSiteFeedback } from './data/feedback.ts'
import { seedSiteReports } from './data/reports.ts'

const NOT_YET_SAFEGUARDS =
  "not recorded until the server's own contract run has it (5.14, part 4); the shape is docs/api.md's"

const NOT_YET_OWN_MOVES = "not recorded until the server's own contract run has it; the shape is docs/api.md's"

// What the contract suite does not record, and why.
export const ADMIN_UNRECORDED: Record<string, string> = {
  'GET /api/account/storage/spaces 200': NOT_YET_OWN_MOVES,
  'POST /api/account/storage/moves 202': NOT_YET_OWN_MOVES,
  'GET /api/account/storage/moves 200': NOT_YET_OWN_MOVES,
  'DELETE /api/account/storage/moves/01FPROBEW1 204': NOT_YET_OWN_MOVES,
  'PUT /api/admin/storage/extension 200': NOT_YET_OWN_MOVES,
  'PUT /api/admin/storage/rules 200': NOT_YET_OWN_MOVES,
  'DELETE /api/spaces/default/assets/missing 200': NOT_YET_OWN_MOVES,
  'GET /api/admin/storage/organizations 200': NOT_YET_OWN_MOVES,
  'POST /api/admin/ip-places/update 202': 'the contract run downloads nothing (the Go API tests do)',
  'POST /api/admin/ip-places/test 200': 'the contract run asks no outside source (the Go API tests do)',
  'POST /api/admin/audit/{}/ip-details 200': 'the contract run asks no outside provider (the Go API tests do)',
  'GET /api/admin/github/providers 200':
    "not recorded until the server's own contract run has it (5.10); the shape is docs/api.md's",
  'POST /api/admin/github/providers 201': "not recorded until the server's own contract run has it (5.10)",
  'GET /api/admin/github/providers/acme-ghes 200': "not recorded until the server's own contract run has it (5.10)",
  'PUT /api/admin/github/providers/acme-ghes 200': "not recorded until the server's own contract run has it (5.10)",
  'POST /api/admin/github/providers/acme-ghes/check 200':
    "not recorded until the server's own contract run has it (5.10)",
  'POST /api/admin/github/providers/acme-ghes/manifest 200':
    "not recorded until the server's own contract run has it (5.10)",
  'POST /api/admin/github/providers/acme-ghes/manifest/retry 200':
    "not recorded until the server's own contract run has it (5.10)",
  'POST /api/connections/github/device 200': 'needs a GitHub that answers a device code',
  'POST /api/connections/github/device/poll 202': 'needs a GitHub that answers a device code',
  'GET /api/admin/tenant/hosts 200': "not recorded until the server's own contract run has them (5.14)",
  'POST /api/admin/tenant/hosts 201': "not recorded until the server's own contract run has them (5.14)",
  'POST /api/admin/tenant/hosts/{}/check 200': "not recorded until the server's own contract run has them (5.14)",
  'GET /api/admin/tenant/scim 200': "not recorded until the server's own contract run has it (5.10)",
  'POST /api/admin/tenant/scim/tokens 201': "not recorded until the server's own contract run has it (5.10)",
  'GET /api/admin/terms 200':
    "not recorded until the server's own contract run has it (5.14); the shape is docs/api.md's",
  'POST /api/account/terms 200':
    "not recorded until the server's own contract run has it (5.14); the shape is docs/api.md's",
  'GET /api/admin/users/{}/view-as 200': NOT_YET_SAFEGUARDS,
  'GET /api/admin/approvals 200': NOT_YET_SAFEGUARDS,
  'GET /api/admin/approvals/{} 200': NOT_YET_SAFEGUARDS,
  'POST /api/admin/approvals/{} 200': NOT_YET_SAFEGUARDS,
  'GET /api/me/view-requests 200': NOT_YET_SAFEGUARDS,
  'POST /api/me/view-requests/{} 200': NOT_YET_SAFEGUARDS,
  'POST /api/spaces/default/storage/move 200':
    'the contract suite has no space whose storage mode allows a move to be answered with 200 (the Go API tests do)',
  'GET /api/spaces/default/storage/move 200':
    'the contract suite makes no move that runs, so it has none to follow (the Go API tests do); the answer is the job',
  'GET /api/spaces/{}/remote/job 200':
    'the contract suite connects no space by a job (the Go API tests do); the answer is the job',
  'POST /api/spaces/{}/remote/job/retry 202':
    'the contract suite connects no space by a job (the Go API tests do); the answer is the job',
  'GET /api/admin/storage/pressure 200':
    "the contract server's pressure controller is not recorded yet; the answer follows docs/api.md",
  'PUT /api/{}/pressure 200': "the mock's own route, to change the band; the server has none",
  'GET /api/admin/tenants/{}/members 200':
    'no contract case lists an organization members page yet (the Go API tests do)',
  'PATCH /api/admin/tenants/{}/members/{} 200': 'no contract case changes a membership yet (the Go API tests do)',
  'PUT /api/admin/tenants/{}/members/{}/emergency 200':
    'no contract case designates an emergency account yet (the Go API tests do)',
  'GET /api/users/{}/passkeys 200': 'the suite has no person with a passkey',
  'POST /api/users/{}/password-reset 200': 'needs mail',
  'GET /api/admin/tenants/{}/overview 200': 'no contract case reads a tenant overview yet',
  'POST /api/admin/spaces/{}/move-tenant 200':
    "not recorded until the server's own contract run has it (5.14); the shape is docs/api.md's",
  'POST /api/admin/spaces/{}/move-tenant 202':
    "not recorded until the server's own contract run has it (5.14); the shape is docs/api.md's",
  'POST /api/admin/tenants/{}/merge-into 200':
    "not recorded until the server's own contract run has it (5.14); the shape is docs/api.md's",
  'POST /api/admin/tenants/{}/merge-into 202':
    "not recorded until the server's own contract run has it (5.14); the shape is docs/api.md's",
  'POST /api/admin/groups/{}/members/batch 200': 'no contract case adds people to a group in a batch yet',
  'PUT /api/admin/mail 200': 'needs mail',
  'POST /api/admin/mail/test 200': 'needs mail',
  'POST /api/admin/tenants/{}/mail/test 200': 'needs a mail server',
  'POST /api/admin/tenants/{}/captcha/test 200': 'needs a captcha provider',
  'PUT /api/admin/tenants/{}/storage/target 200': 'needs a GitHub installation',
  'POST /api/admin/storage/site-target/rebuild 202': 'needs a GitHub installation',
  'PUT /api/admin/storage/site-target 200': 'needs a GitHub installation',
  'POST /api/admin/storage/site-target/check 200': 'needs a GitHub installation',
  'PUT /api/admin/storage/bucket 200': 'needs an S3-compatible endpoint',
  'POST /api/admin/storage/bucket/check 200': 'needs an S3-compatible endpoint',
  'POST /api/admin/tenants/{}/storage/target/check 200': 'needs a GitHub installation',
  'DELETE /api/admin/tenants/{}/storage/target 204': 'needs a GitHub installation',
  'POST /api/admin/tenants/{}/daily/try 200': 'needs an interface to ask',
  'GET /api/admin/security 200': 'no contract case reads the sign-in security yet',
  'PUT /api/admin/security 200': 'needs a captcha',
  'GET /api/admin/providers 200': 'needs a provider',
  'POST /api/admin/providers 201': 'needs a provider',
  'PATCH /api/admin/providers/other 200': 'needs a provider',
  'POST /api/admin/providers/campus/saml/rotate 200': 'needs a SAML provider',
  'DELETE /api/admin/providers/campus/saml/rotate 200': 'needs a SAML provider',
  'POST /api/admin/providers/campus/saml/rotate/finish 200': 'needs a SAML provider',
  'POST /api/admin/tenants/{}/providers/{}/saml/rotate 200': 'needs a SAML provider',
  'DELETE /api/admin/tenants/{}/providers/{}/saml/rotate 200': 'needs a SAML provider',
  'POST /api/admin/tenants/{}/providers/{}/saml/rotate/finish 200': 'needs a SAML provider',
  'POST /api/admin/providers/company/check 200': 'needs a provider',
  'POST /api/admin/providers/company/test 200': 'needs a provider',
  'GET /api/admin/providers/company/test 200': 'needs a provider',
  'POST /api/admin/domains/{}/assign 200': 'needs a domain verified by DNS',
  'POST /api/admin/tenants/{}/join-requests/{}/approve 200': 'needs mail and a domain verified by DNS',
  'POST /api/admin/tenants/{}/join-requests/{}/deny 200': 'needs mail and a domain verified by DNS',
  'POST /api/admin/tenants/{}/providers 201': 'needs a provider',
  'GET /api/admin/tenants/{}/providers/{} 200': 'needs a provider',
  'PATCH /api/admin/tenants/{}/providers/{} 200': 'needs a provider',
  'POST /api/admin/tenants/{}/providers/{}/check 200': 'needs a provider',
  'POST /api/admin/tenants/{}/providers/{}/test 200': 'needs a provider',
  'GET /api/admin/tenants/{}/providers/{}/test 200': 'needs a provider',
  'DELETE /api/admin/tenants/{}/providers/{} 204': 'needs a provider',

  'PUT /api/admin/daily/providers/hitokoto 200': 'no contract case changes a provider yet',

  // Joining and leaving organizations as an account that exists (3.7 part 8): the contract server has one account
  // and no organization, no verified domain and no mail; the Go API tests make them.
  'GET /api/account/joinable 200': 'needs a domain verified by DNS (the Go API tests make one)',
  'POST /api/join-requests 201': 'needs a domain verified by DNS (the Go API tests make one)',
  'POST /api/join-requests 202': 'needs a domain verified by DNS (the Go API tests make one)',
  'DELETE /api/account/join-requests/{} 204': 'needs a request to join, which needs a verified domain',
  'POST /api/account/invites/accept 201': 'needs an organization with an invitation (the Go API tests make one)',
  'POST /api/tenants 201': 'needs mail and tenancy, which the contract server has not',
  'GET /api/account/tenants/{}/leave 200': 'needs an organization the person is in (the Go API tests make one)',
  'DELETE /api/account/tenants/{} 204': 'needs an organization the person is in (the Go API tests make one)',
  'GET /api/admin/tenants/{}/members/{}/removal 200': 'no contract case reads the plan of removing a member yet',
}

type Call = [method: string, path: string, body?: unknown | (() => unknown)]

const draftBody = (rev: number, body = 'Text') => ({
  rev,
  kind: 'warning',
  audience: 'all',
  bar: true,
  barDays: 7,
  mail: false,
  lang: 'en-US',
  texts: { 'en-US': { title: 'Draft', body }, 'zh-CN': { title: '草稿', body: '正文' } },
  conditions: { platforms: [{ platform: 'web', from: '', below: '' }], role: '', langs: ['en-US', 'zh-CN'] },
})

export function adminProbes(fx: FixtureServer): Call[] {
  const d = fx.data
  d.announcements.push(
    sentAnnouncement('an_01LIVE', 'warning', ['维护', '[状态](https://status.example.com)'], ['Maintenance', 'Soon.']),
    announcement({ id: 'an_01SPARE' }),
    announcement({ id: 'an_01DRAFT', texts: { 'en-US': { title: 'Draft', body: 'Text' } } }),
  )
  d.announcing.crowd.push({ lang: 'en-US', orgAdmin: false, devices: [{ platform: 'android', version: '1.3.2' }] })
  seedSiteFeedback(d.admin.feedback.items)
  seedSiteReports(d.admin.reports.items, Date.parse('2026-12-21T08:00:00Z'))
  const at = '2026-11-20T08:00:00Z'
  // A second person with a sign-in, a linked sign-in and a passkey, a group, a plan, a tenant, a token and a grant.
  d.auth.users.push({
    ...d.auth.users[0],
    id: '01FXDAVE01',
    username: 'dave',
    name: '戴夫',
    role: 'member',
    siteAdmin: false,
    password: 'x',
  })
  // A request of Dave's that waits for the caller's approval, and a view of the caller that waits for their answer.
  d.admin.safeguards.approvals.push({
    id: 'ap_SEED',
    kind: 'view_as',
    tenant: { id: '0000000000', name: 'Default' },
    requester: { id: '01FXDAVE01', name: '戴夫' },
    subject: { id: d.auth.users[0].id, name: d.auth.users[0].name },
    reason: 'a ticket',
    created: Date.now() - 60_000,
    expires: Date.now() + 86_400_000,
    state: 'pending',
    key: d.auth.users[0].id,
  })
  d.admin.safeguards.inbox.push({
    id: 'va_SEED',
    by: { name: '戴夫' },
    reason: 'a ticket',
    created: Date.now() - 60_000,
    startsAt: Date.now() + 86_400_000,
    state: 'waiting',
  })
  d.admin.people['01FXDAVE01'] = {
    sessions: [{ id: 's1', userAgent: 'Firefox', method: 'password', created: at, lastUsed: at }],
    links: [
      {
        id: 'i1',
        providerId: 'company',
        provider: 'Company',
        slug: 'company',
        kind: 'oidc',
        label: 'dave@company',
        signin: true,
        created: at,
      },
    ],
    passkeys: [{ id: 'k1', name: 'Key', created: at, lastUsed: null, synced: false }],
  }
  d.admin.groups.push({
    id: '01GPONE001',
    name: '编辑',
    description: '',
    source: 'local',
    people: 0,
    admins: 0,
    spaces: 0,
    mappedFrom: [],
    created: at,
    updated: at,
    members: [d.auth.users[0].id],
    adminIds: [d.auth.users[0].id],
    spaceRefs: [{ id: 'default', name: '我的笔记', role: 'editor', permissions: ['read', 'write'] }],
  })
  d.admin.tenants.push({
    ...d.admin.tenants[0],
    id: '01TNTWO001',
    slug: 'team',
    name: 'Team',
    default: false,
    origin: 'admin',
  })
  // The organization Team is merged into.
  d.admin.tenants.push({
    ...d.admin.tenants[0],
    id: '01TNTWO002',
    slug: 'club',
    name: 'Club',
    default: false,
    origin: 'admin',
  })
  d.admin.members['01TNTWO002'] = [
    { userId: '01FXDAVE01', role: 'member', via: 'invite', state: 'active', emergency: false, joined: at },
  ]
  d.admin.tokens.push({
    id: '01TK000001',
    needsRemake: false,
    name: 'script',
    prefix: 'pb_abc',
    access: 'read',
    spaces: [],
    tenant: '0000000000',
    created: at,
    expires: '2027-01-01T00:00:00Z',
    lastUsed: null,
    revoked: null,
    state: 'active',
    owner: { id: d.auth.users[0].id, username: d.auth.users[0].username, name: d.auth.users[0].name },
  })
  d.admin.grants.push({
    id: '01GR000001',
    needsRemake: false,
    app: 'app.example',
    client: { name: 'app', id: 'https://app.example/' },
    tenant: '0000000000',
    access: 'read',
    effective: 'read',
    reason: null,
    ends: null,
    spaces: [],
    created: at,
    lastUsed: at,
    owner: { id: d.auth.users[0].id, username: d.auth.users[0].username, name: d.auth.users[0].name },
  })
  d.admin.providers.push({
    id: 'company',
    owner: 'site',
    slug: 'company',
    kind: 'oidc',
    class: 'sso',
    template: '',
    name: 'Company',
    icon: '',
    enabled: true,
    order: 1,
    mergeVerifiedEmail: false,
    tenant: '0000000000',
    tenants: 'all',
    domains: [],
    groups: { enabled: false, claim: '', missing: 'keep', map: [], allow: [] },
    oidc: {
      issuer: 'https://idp.example',
      clientId: 'c',
      hasSecret: true,
      scopes: ['openid'],
      redirectUrl: '',
    },
    status: { ok: true, checked: at, message: '' },
    people: 0,
    created: at,
    updated: at,
  })
  // A tenant's own provider (3.6 d3), as its administrators' POST makes one.
  d.admin.providers.push({
    ...d.admin.providers[d.admin.providers.length - 1],
    id: '01SSPROBE1',
    owner: '01TNTWO001',
    slug: 'team-sso',
    name: 'Two SSO',
    tenant: '01TNTWO001',
    tenants: null,
  })
  // SAML providers, the site's and a tenant's, for the rotation of a signing key.
  const saml = makeProvider(
    { slug: 'campus', kind: 'saml', name: 'Campus', saml: { metadataUrl: 'https://idp.example/m' } },
    at,
    3,
  )
  d.admin.providers.push(saml, {
    ...saml,
    id: '01SSPROBE2',
    owner: '01TNTWO001',
    slug: 'team-saml',
    tenant: '01TNTWO001',
    tenants: null,
    saml: { ...saml.saml! },
  })
  const extra = sharedSpace(d, 'editor').info.id
  const me = { id: d.auth.users[0].id, username: d.auth.users[0].username }
  d.admin.invites.push({
    id: 'IVSEED',
    role: 'member',
    created: at,
    expires: at,
    createdBy: me.username,
    tenant: '0000000000',
  })
  for (const id of ['RCSEED1', 'RCSEED2'])
    d.admin.recycle.push({
      id,
      kind: 'space',
      tenant: '0000000000',
      space: { id: 'gone', name: '旧空间', personal: false },
      user: null,
      with: [],
      bytes: 0,
      deletedAt: at,
      deletedBy: me,
      purgeAt: at,
      reason: '',
      state: 'ready',
      job: null,
      restorable: true,
      problems: [],
    })
  d.admin.exports.push({
    id: 'EXSEED',
    tenant: '0000000000',
    madeBy: me,
    spaces: [{ space: 'default', name: '我的笔记', spaceId: 'default', open: true }],
    history: false,
    state: 'ready',
    warnings: [],
    missing: 0,
    bytes: 0,
    created: at,
    expires: at,
    total: 1,
    done: 1,
    bytesDone: 0,
  })
  d.admin.jobs.push({
    id: 'JBSEED',
    kind: 'bulk',
    subject: '',
    action: 'disable_spaces',
    state: 'done',
    total: 1,
    done: 1,
    bytesTotal: 0,
    bytesDone: 0,
    failed: [],
    error: '',
    created: at,
    updated: at,
    expires: null,
    madeBy: me,
  })
  // A connection that failed and can be tried again, of a space of its own: the default one is connected by a call.
  const connecting = sharedSpace(d, 'owner').info.id
  // A move that waits for its turn, to be canceled.
  d.area.own.moves.push({
    space: { id: '01FPROBEW1', name: 'Waiting' },
    what: ['notes'],
    name: 'petalbook-waiting',
    assetsName: 'petalbook-waiting-assets',
    owner: 'probe',
    since: Date.parse(at) + 100 * 365 * 86_400_000,
    play: 'ok',
  })
  sceneOfConnect(d, connecting, 'unreached', Date.parse(at))
  // A move of the default space that has ended, for its owners' view of it.
  d.admin.jobs.push({
    id: 'JBMOVE',
    kind: 'storage.move',
    subject: 'default',
    state: 'done',
    total: 5,
    done: 5,
    bytesTotal: 0,
    bytesDone: 0,
    failed: [],
    error: '',
    created: at,
    updated: at,
    expires: null,
    madeBy: me,
  })
  d.spaces[0].checks.push({
    kind: 'no_id',
    path: 'Notes/x.md',
    id: d.spaces[0].pages[0].id,
    message: 'no id',
    rev: 'r1',
    detail: {},
    fix: 'add_id',
  })
  d.spaces.find((s) => s.info.id === extra)!.info.sync = 'ok'
  d.spaces.find((s) => s.info.id === extra)!.publishing.section.slug = 'probe-other'
  // Something sent today and yesterday, so the traffic's answers have something in them.
  const sent = { sent: 2048, pictures: 1024, downloads: 512, views: 2 }
  d.admin.traffic.push({ space: extra, days: [sent, sent] })
  const S = `/api/admin/spaces/${extra}`
  const U = '/api/users/01FXDAVE01'
  const T = '/api/admin/tenants/01TNTWO001'

  d.admin.members['01TNTWO001'] = [
    {
      userId: '01FXDAVE01',
      role: 'member',
      via: 'invite',
      state: 'active',
      emergency: false,
      joined: '2026-01-01T00:00:00Z',
    },
    // The signed-in person is in it too, by its domain: the account's own routes of leaving it.
    {
      userId: d.auth.users[0].id,
      role: 'member',
      via: 'domain',
      state: 'active',
      emergency: false,
      joined: '2026-01-02T00:00:00Z',
    },
  ]
  // What the person may join, one of which they asked to already; the invitation, once it names an organization.
  d.auth.joinable = [
    { tenant: { id: '01TNGAMMA', slug: 'gamma', name: 'Gamma' }, domain: 'gamma.example', join: 'auto', request: null },
    { tenant: { id: '01TNBETAX', slug: 'beta', name: 'Beta' }, domain: 'beta.example', join: 'request', request: null },
    {
      tenant: { id: '01TNEPSIL', slug: 'epsilon', name: 'Epsilon' },
      domain: 'epsilon.example',
      join: 'request',
      request: { id: 'JR1', state: 'pending', created: at, expires: '2026-12-20T08:00:00Z' },
    },
  ]
  const G = '/api/admin/groups/01GPONE001'
  // The organization lets a group's administrators appoint, so the person's own PATCH is answered.
  d.admin.settings.find((x) => x.key === 'groups.adminsAppoint')!.site.value = true
  // Two custom roles of that organization, one of each level, and a space of it that offers its roles.
  d.admin.roles['01TNTWO001'] = [
    {
      id: '01JRPROBE1',
      scope: 'tenant',
      name: 'Auditors',
      description: 'Reads the audit log',
      keys: ['tenant.audit.read', 'tenant.users.read'],
      created: at,
      updated: at,
      holders: [{ kind: 'user', id: '01FXDAVE01', since: at }],
    },
    {
      id: '01JRPROBE2',
      scope: 'space',
      name: 'Moderator',
      description: '',
      keys: ['space.read', 'space.write', 'space.members.manage'],
      created: at,
      updated: at,
      holders: [],
    },
    {
      id: '01JRPROBE3',
      scope: 'space',
      name: 'Reader plus',
      description: '',
      keys: ['space.read'],
      created: at,
      updated: at,
      holders: [],
    },
  ]
  const R = `${T}/roles`
  return [
    // the announcements: what a person reads and closes, then writing, sending and withdrawing
    ['GET', '/api/notifications/unread'],
    ['GET', '/api/notifications?kind=announcement'],
    ['GET', '/api/announcements/an_01LIVE'],
    ['POST', '/api/announcements/an_01LIVE/close'],
    ['GET', '/api/admin/announcements?state=live'],
    ['GET', '/api/admin/announcements/an_01LIVE'],
    ['POST', '/api/admin/announcements', { from: 'an_01LIVE' }],
    ['DELETE', '/api/admin/announcements/an_01SPARE'],
    ['PUT', '/api/admin/announcements/an_01DRAFT', draftBody(1)],
    [
      'POST',
      '/api/admin/announcements/preview',
      { ...draftBody(2), texts: { 'en-US': { title: 'x', body: '<b>no</b>' } } },
    ],
    ['GET', '/api/admin/announcements/devices'],
    ['POST', '/api/admin/announcements/audience', { conditions: { platforms: [{ platform: 'android' }] } }],
    ['POST', '/api/admin/announcements/an_01DRAFT/show-me', { rev: 2 }],
    ['GET', '/api/notifications/unread'],
    ['GET', '/api/notifications?kind=announcement'],
    ['GET', '/api/admin/announcements?state=draft'],
    [
      'POST',
      '/api/admin/announcements/an_01DRAFT/send',
      () => ({
        confirm: fx.call('POST', '/api/admin/confirm', {
          action: 'send_announcement',
          announcement: 'an_01DRAFT',
          rev: 2,
        }).body.confirm,
      }),
    ],
    ['PATCH', '/api/admin/announcements/an_01LIVE/bar', { until: '2000-01-01T00:00:00Z' }],
    ['POST', '/api/admin/announcements/an_01LIVE/withdraw'],
    // the check page
    ['GET', '/api/spaces/default/checks'],
    ['POST', '/api/spaces/default/checks/fix', { kind: 'no_id', path: 'Notes/x.md', baseRev: 'r1' }],
    ['GET', '/api/users'],
    ['GET', U],
    ['PATCH', U, { name: '戴夫' }],
    ['GET', `${U}/memberships`],
    // the usage overview
    ['GET', '/api/admin/usage/clients'],
    ['GET', '/api/admin/usage/versions'],
    ['GET', `${U}/sessions`],
    ['GET', `${U}/links`],
    ['GET', `${U}/passkeys`],
    ['DELETE', `${U}/passkeys/k1`],
    ['DELETE', `${U}/links/i1`],
    ['DELETE', `${U}/sessions/s1`],
    ['DELETE', `${U}/sessions`],
    ['POST', `${U}/password`, { password: 'a-long-password' }],
    ['POST', `${U}/password-reset`, {}],
    ['GET', `${T}/members`],
    ['GET', `${T}/members/01FXDAVE01/removal`],
    [
      'PUT',
      `${T}/members/01FXDAVE01/emergency`,
      () => {
        // A ready administrator, and the confirmation of what is done to them.
        const m = d.admin.members['01TNTWO001']!.find((x) => x.userId === '01FXDAVE01')!
        m.role = 'admin'
        m.state = 'active'
        d.auth.users.find((u) => u.id === '01FXDAVE01')!.passkeys = 1
        const ask = { action: 'set_emergency', tenant: '01TNTWO001', users: ['01FXDAVE01'], emergency: true }
        const plan = fx.handle('POST', '/api/admin/confirm', JSON.stringify(ask))
        return { emergency: true, confirm: (plan.body as { confirm: string }).confirm }
      },
    ],
    // custom roles and who holds them
    ['GET', R],
    ['GET', `${R}?level=space`],
    ['GET', `${R}?heldBy=user:01FXDAVE01`],
    ['GET', `${R}?heldBy=group:01GPONE001`],
    ['POST', R, { scope: 'tenant', name: 'Helpers', description: '', keys: ['tenant.groups.read'] }],
    ['POST', R, { scope: 'space', name: 'Writers', keys: ['space.read', 'space.write'] }],
    ['GET', `${R}/01JRPROBE1`],
    ['GET', `${R}/01JRPROBE2`],
    ['PATCH', `${R}/01JRPROBE1`, { description: 'Reads the log', keys: ['tenant.audit.read'] }],
    ['PUT', `${R}/01JRPROBE1/holders/group/01GPONE001`],
    ['DELETE', `${R}/01JRPROBE1/holders/group/01GPONE001`],
    ['DELETE', `${R}/01JRPROBE3`],
    ['GET', '/api/spaces/default/roles'],
    ['GET', '/api/account/joinable'],
    ['POST', '/api/join-requests', { tenant: 'gamma' }],
    ['POST', '/api/join-requests', { tenant: 'beta' }],
    ['DELETE', '/api/account/join-requests/JR1'],
    [
      'POST',
      '/api/account/invites/accept',
      () => {
        d.auth.invite = { token: 'inv', role: 'member', tenant: { id: '01TNZETA01', slug: 'zeta', name: 'Zeta' } }
        return { token: 'inv' }
      },
    ],
    [
      'POST',
      '/api/tenants',
      () => {
        d.auth.orgCreation = true
        return { name: 'Mine', slug: 'mine' }
      },
    ],
    ['GET', '/api/account/tenants/01TNTWO001/leave'],
    ['DELETE', '/api/account/tenants/01TNTWO001', {}],
    ['PATCH', `${T}/members/01FXDAVE01`, { state: 'suspended' }],
    ['DELETE', `${T}/members/01FXDAVE01`],
    ['GET', '/api/invites'],
    ['POST', '/api/invites', { role: 'member' }],
    ['POST', '/api/admin/users', { username: 'erin', name: 'Erin', email: 'erin@example.test', role: 'member' }],
    ['DELETE', '/api/invites/IVSEED'],
    ['GET', '/api/admin/users/01FXDAVE01/deletion'],
    ['POST', '/api/admin/users/01FXDAVE01/view-as', { reason: 'a report' }],
    ['GET', '/api/admin/users/01FXDAVE01/view-as'],
    ['DELETE', '/api/admin/users/01FXDAVE01/view-as'],
    ['GET', '/api/admin/approvals'],
    ['GET', '/api/admin/approvals/ap_SEED'],
    ['POST', '/api/admin/approvals/ap_SEED', { approve: true }],
    ['GET', '/api/me/view-requests'],
    ['POST', '/api/me/view-requests/va_SEED', { agree: true }],
    ['GET', '/api/admin/spaces'],
    ['GET', `${S}`],
    // A space that follows a remote is archived, and restored.
    ['POST', `${S}/archive`],
    ['PUT', `${S}/storage`, { pin: true }],
    ['POST', `${S}/transfer`, { userId: '01FXDAVE01' }],
    ['POST', `${S}/takeover`, { reason: 'a report' }],
    ['POST', `${S}/evict`],
    ['POST', `${S}/restore`],
    ['GET', '/api/admin/publishing/traffic'],
    ['GET', '/api/admin/publishing/traffic?period=days30'],
    ['GET', `/api/admin/publishing/traffic/${extra}`],
    ['POST', `${S}/publishing/takedown`, { reason: 'a complaint' }],
    ['DELETE', `${S}/publishing/takedown`],
    ['POST', `${S}/disable`],
    ['POST', `${S}/enable`],
    ['GET', `${S}/deletion`],
    ['POST', `${S}/view`, { reason: 'a report' }],
    ['DELETE', `${S}/view`],
    ['GET', '/api/admin/status'],
    ['GET', '/api/admin/status/work'],
    ['GET', '/api/admin/jobs?state=trouble'],
    ['GET', '/api/admin/dashboard'],
    ['GET', '/api/admin/permissions'],
    ['GET', '/api/admin/scopes'],
    ['GET', '/api/admin/storage'],
    ['GET', '/api/admin/storage/pressure'],
    ['GET', '/api/admin/tenants/0000000000/storage/usage'],
    ['GET', '/api/admin/tenants/0000000000/storage/moves'],
    ['GET', '/api/admin/storage/site-target'],
    // GitHub providers: an organization's own beside the site's, and connecting with a code.
    ['GET', '/api/admin/github/providers'],
    ['POST', '/api/admin/github/providers', { id: 'probe', baseUrl: 'https://ghe.probe.example' }],
    ['GET', '/api/admin/github/providers/acme-ghes'],
    ['PUT', '/api/admin/github/providers/acme-ghes', { appId: '9' }],
    ['POST', '/api/admin/github/providers/acme-ghes/check'],
    ['POST', '/api/admin/github/providers/acme-ghes/manifest', {}],
    ['POST', '/api/admin/github/providers/acme-ghes/manifest/retry'],
    ['DELETE', '/api/admin/github/providers/probe'],
    ['POST', '/api/connections/github/device'],
    ['POST', '/api/connections/github/device/poll'],
    ['PUT', '/api/admin/storage/site-target', { kind: 'github', installation: 5001 }],
    ['POST', '/api/admin/storage/site-target/check'],
    // The rebuild goes with the token of its own plan.
    [
      'POST',
      '/api/admin/storage/site-target/rebuild',
      () => ({
        confirm: (
          fx.handle('POST', '/api/admin/confirm', JSON.stringify({ action: 'rebuild_site' })).body as {
            confirm: string
          }
        ).confirm,
      }),
    ],
    ['DELETE', '/api/admin/storage/site-target'],
    ['GET', '/api/admin/storage/bucket'],
    [
      'PUT',
      '/api/admin/storage/bucket',
      {
        endpoint: 'https://s3.example.com',
        region: 'eu-1',
        bucket: 'petalbook',
        prefix: 'pb/',
        pathStyle: true,
        accessKey: 'access',
        secretKey: 'secret',
      },
    ],
    ['POST', '/api/admin/storage/bucket/check'],
    ['DELETE', '/api/admin/storage/bucket'],
    ['POST', '/api/spaces/default/storage/move', { mode: 'own' }],
    ['GET', '/api/spaces/default/storage/move'],
    ['GET', `/api/spaces/${connecting}/remote/job`],
    ['POST', `/api/spaces/${connecting}/remote/job/retry`],
    ['PUT', '/api/_mock/pressure', { band: 'elevated' }],
    // Moving one's own spaces together, and prolonging a last day.
    ['GET', '/api/account/storage/spaces'],
    [
      'POST',
      '/api/account/storage/moves',
      { spaces: [{ id: 'NOPE' }], what: ['notes'], target: { provider: 'github', owner: 'probe' } },
    ],
    ['GET', '/api/account/storage/moves'],
    ['DELETE', '/api/account/storage/moves/01FPROBEW1'],
    ['GET', '/api/spaces/default/assets/missing'],
    ['DELETE', '/api/spaces/default/assets/missing', { all: true }],
    ['PUT', '/api/admin/storage/extension', { kind: 'user', id: '01FXDAVE01', until: '2099-01-01T00:00:00Z' }],
    ['GET', '/api/admin/storage/organizations'],
    ['PUT', '/api/admin/storage/rules', { remotes: { graceDays: 30 } }],
    ['GET', '/api/admin/storage/people'],
    ['GET', '/api/admin/storage/people/01FXDAVE01'],
    ['GET', '/api/admin/usage'],
    ['POST', `${S}/size`],
    ['POST', '/api/admin/confirm', { action: 'pin', spaces: ['default'] }],
    [
      'POST',
      '/api/admin/bulk',
      () => ({
        confirm: fx.call('POST', '/api/admin/confirm', { action: 'disable_spaces', spaces: ['default'] }).body.confirm,
      }),
    ],
    ['GET', '/api/admin/jobs/JBSEED'],
    ['GET', '/api/admin/jobs'],
    ['GET', '/api/admin/jobs?kind=export'],
    ['POST', '/api/admin/exports', { spaces: ['default'] }],
    ['GET', '/api/admin/exports'],
    ['DELETE', '/api/admin/exports/EXSEED'],
    // Moving a space to another organization (5.14): the dry run, then the job.
    ['POST', `${S}/move-tenant`, { tenant: '01TNTWO002', owner: '01FXDAVE01', dryRun: true }],
    ['POST', `${S}/move-tenant`, { tenant: '01TNTWO002', owner: '01FXDAVE01' }],
    ['DELETE', S, { reason: 'tidy' }],
    ['GET', '/api/admin/recycle'],
    ['POST', '/api/admin/recycle/RCSEED1/restore'],
    ['DELETE', '/api/admin/recycle/RCSEED2?confirm=x'],
    ['GET', '/api/admin/tenants'],
    ['POST', '/api/admin/tenants', { slug: 'third', name: 'Third' }],
    ['GET', T],
    ['GET', `${T}/overview`],
    ['PATCH', T, { name: 'Team' }],
    ['PUT', `${T}/plan`, { plan: null }],
    ['GET', `${T}/settings`],
    ['PUT', `${T}/settings/quota.people`, { siteRule: { value: 7 } }],
    // As the contract suite can: nothing is published (no DNS), so a check finds nothing and nothing is verified.
    ['POST', `${T}/domains`, { domain: 'probe.example' }],
    ['POST', `${T}/domains`, { domain: 'other.example' }],
    ['GET', `${T}/domains`],
    ['POST', `${T}/domains/probe.example/verify`],
    ['POST', `${T}/domains/probe.example/code`],
    // Merging it into Club (5.14): the dry run, then the job.
    ['POST', `${T}/merge-into`, { target: '01TNTWO002', dryRun: true }],
    ['POST', `${T}/merge-into`, { target: '01TNTWO002', dryRun: false }],
    ['PATCH', `${T}/domains/probe.example`, { restrictOrgs: true }],
    ['GET', `${T}/domains`],
    ['GET', '/api/admin/domains'],
    // An organization's own addresses (5.14): nothing is published, so a check finds nothing.
    ['GET', '/api/admin/tenant/hosts'],
    ['POST', '/api/admin/tenant/hosts', { host: 'docs.probe.example' }],
    ['POST', '/api/admin/tenant/hosts/docs.probe.example/check'],
    ['GET', '/api/admin/tenant/hosts'],
    ['DELETE', '/api/admin/tenant/hosts/docs.probe.example'],
    // SCIM provisioning (5.10): the page, a token made and the same token revoked.
    ['GET', '/api/admin/tenant/scim'],
    ['POST', '/api/admin/tenant/scim/tokens', { name: 'probe' }],
    ['DELETE', '/api/admin/tenant/scim/tokens/scim-1'],
    // In-app feedback (item 7): an upload (the call with no bytes is the stand-in picture), sending with it, the site's list,
    // an item, its screenshot, and closing one.
    ['POST', '/api/feedback/uploads'],
    [
      'POST',
      '/api/feedback',
      () => ({
        to: 'site',
        kind: 'problem',
        text: 'probe',
        page: '/s/default/recent',
        diagnostics: true,
        screen: '1x1',
        language: 'en',
        screenshot: fx.data.admin.feedback.uploads[0]?.id,
      }),
    ],
    ['GET', '/api/admin/feedback?to=site&state=open'],
    ['GET', '/api/admin/feedback/01FBSITE01'],
    ['GET', '/api/admin/feedback/01FBSITE01/screenshot'],
    ['PATCH', '/api/admin/feedback/01FBSITE02', { state: 'closed', reply: 'Thank you.' }],
    // The word filter's lists: the site's, and an organization's.
    ['GET', '/api/admin/moderation/words'],
    ['PATCH', '/api/admin/moderation/words', { list: 'refuse', add: ['zzprobe', 'x'] }],
    ['GET', '/api/admin/tenants/01TNTWO001/moderation/words'],
    ['PATCH', '/api/admin/tenants/01TNTWO001/moderation/words', { list: 'flag', add: ['zzprobe'] }],
    // Reports: sending one (of a person), the site's list, an item, its copies and an image, holding, withdrawing, closing.
    ['POST', '/api/reports', { target: { kind: 'person', user: '01FXDAVE01' }, category: 'spam' }],
    ['GET', '/api/admin/reports?state=open'],
    ['GET', '/api/admin/reports?state=closed'],
    ['GET', '/api/admin/reports/01RPSITE01'],
    ['GET', '/api/admin/reports/01RPSITE01/copies/1'],
    ['GET', '/api/admin/reports/01RPSITE02/copies/1'],
    ['GET', '/api/admin/reports/01RPSITE03/copies/1'],
    ['GET', '/api/admin/reports/01RPSITE01/copies/1/files/0'],
    ['PATCH', '/api/admin/reports/01RPSITE01', { held: true }],
    ['PATCH', '/api/admin/reports/01RPSITE04', { overturned: true, note: 'x' }],
    ['POST', '/api/admin/reports/close', { ids: ['01RPSITE01'], actions: ['warn'], note: 'x' }],
    // The welcome pages' template (Welcome pages): the site's own and an organization's, none set.
    ['GET', '/api/admin/welcome'],
    ['GET', `${T}/welcome`],
    // The built-in welcome pages: made the first time (201) and used again the second (200).
    ['POST', '/api/admin/welcome/builtin'],
    ['POST', '/api/admin/welcome/builtin'],
    // Agreeing again to changed terms: the counts of the layer the request acts in, and agreeing to the version in force.
    ['GET', '/api/admin/terms'],
    ['POST', '/api/account/terms', { layer: 'site', version: '' }],
    // Requests to join by domain (3.6 d5): the contract suite cannot make one (no mail, no DNS), so only the empty
    // list is recorded; the two waiting here are made as a confirmed sign-up makes them.
    [
      'GET',
      `${T}/join-requests`,
      () => {
        const one = (id: string, username: string) => ({
          id,
          username,
          name: username,
          email: `${username}@probe.example`,
          domain: 'probe.example',
          state: 'pending' as const,
          created: at,
          expires: at,
          decidedAt: null,
          decidedBy: null,
          user: null,
        })
        d.admin.joinRequests['01TNTWO001'] = [one('01JRPROBE1', 'joiner'), one('01JRPROBE2', 'asker')]
        return undefined
      },
    ],
    ['POST', `${T}/join-requests/01JRPROBE1/approve`, {}],
    ['POST', `${T}/join-requests/01JRPROBE2/deny`, {}],
    ['GET', `${T}/join-requests?state=all`],
    // Only a verified domain moves; the contract suite cannot verify one, so it is made verified here, just before.
    [
      'POST',
      '/api/admin/domains/held.example/assign',
      () => {
        d.admin.domains['01TNTWO001'].push({
          ...newDomain('held.example', at, at),
          state: 'verified',
          verifiedAt: at,
          nextCheckAt: at,
        })
        return { tenant: '0000000000' }
      },
    ],
    // A tenant's own single sign-on (3.6 d3): the contract suite has no identity provider, so only the list and the
    // routing of a domain to none are recorded.
    ['GET', `${T}/providers`],
    [
      'POST',
      `${T}/providers`,
      { slug: 'team-new', kind: 'oidc', name: 'New', oidc: { issuer: 'https://idp.example', clientId: 'c' } },
    ],
    ['GET', `${T}/providers/01SSPROBE1`],
    ['PATCH', `${T}/providers/01SSPROBE1`, { name: 'Two' }],
    ['POST', `${T}/providers/01SSPROBE1/check`],
    ['POST', `${T}/providers/01SSPROBE1/test`, { return: '/admin/t/01TNTWO001/settings/signin' }],
    ['GET', `${T}/providers/01SSPROBE1/test`],
    ['PATCH', `${T}/domains/probe.example`, { provider: null }],
    ['POST', `${T}/providers/01SSPROBE2/saml/rotate`],
    ['DELETE', `${T}/providers/01SSPROBE2/saml/rotate`],
    ['POST', `${T}/providers/01SSPROBE2/saml/rotate`],
    ['POST', `${T}/providers/01SSPROBE2/saml/rotate/finish`, { force: true }],
    ['DELETE', `${T}/providers/01SSPROBE1`],
    ['DELETE', `${T}/domains/probe.example`],
    ['GET', `${T}/secrets`],
    ['PUT', `${T}/secrets/mail.password`, { value: 'x' }],
    ['DELETE', `${T}/secrets/mail.password`],
    // A tenant's own mail server (3.6): the contract suite records the settings; it cannot reach a mail server.
    ['GET', `${T}/mail`],
    [
      'PUT',
      `${T}/mail`,
      {
        enabled: false,
        host: 'smtp.example.com',
        port: 587,
        security: 'starttls',
        username: 'bot',
        password: 'x',
        from: 'hello@two.example',
      },
    ],
    ['POST', `${T}/mail/test`, { to: 'me@example.test' }],
    ['DELETE', `${T}/mail`],
    // A tenant's own captcha provider (3.6): the contract suite records the settings; it cannot reach a provider.
    ['GET', `${T}/captcha`],
    ['PUT', `${T}/captcha`, { enabled: false, provider: 'turnstile', siteKey: '1x00', secret: 'x' }],
    ['POST', `${T}/captcha/test`, { token: 'x' }],
    ['DELETE', `${T}/captcha`],
    // A tenant's storage target (3.6): the contract suite has no GitHub App, so only the empty answer is recorded.
    ['GET', `${T}/storage/target`],
    ['PUT', `${T}/storage/target`, { kind: 'github', installation: 5001, prefix: 'n-' }],
    ['POST', `${T}/storage/target/check`],
    ['DELETE', `${T}/storage/target`],
    // A tenant's own daily text interfaces (3.6): the contract suite records the settings; it asks no interface.
    ['GET', `${T}/daily`],
    [
      'PUT',
      `${T}/daily/apis/quotes`,
      {
        id: 'quotes',
        name: 'Quotes',
        lang: 'en',
        url: 'https://example.org/q',
        text: 'q',
        source: '',
        author: '',
        link: '',
        refresh: 'daily',
        refreshMinutes: 0,
        skipNew: true,
        rps: 1,
        enabled: true,
        headers: [{ name: 'X-Api-Key', value: 'x' }],
      },
    ],
    ['PUT', `${T}/daily/providers/hitokoto`, { enabled: true }],
    ['POST', `${T}/daily/try`, { api: {}, lang: 'en', date: '2026-11-20' }],
    ['DELETE', `${T}/daily/apis/quotes`],
    ['DELETE', '/api/admin/tenants/01TNTWO001'],
    ['GET', '/api/admin/secrets'],
    ['PUT', '/api/admin/secrets/mail.password', { value: 'x' }],
    ['DELETE', '/api/admin/secrets/mail.password'],
    ['GET', '/api/admin/settings'],
    ['PUT', '/api/admin/settings/quota.people', { value: 10 }],
    ['GET', '/api/admin/plans'],
    ['POST', '/api/admin/plans', { slug: 'team', name: 'Team', rules: {} }],
    ['PATCH', '/api/admin/plans/team', { description: 'x' }],
    ['DELETE', '/api/admin/plans/team'],
    ['GET', '/api/admin/groups'],
    ['POST', '/api/admin/groups', { name: '新组', source: 'local' }],
    ['GET', G],
    ['PATCH', G, { description: 'x' }],
    ['GET', `${G}/members`],
    ['GET', '/api/groups/01GPONE001'],
    ['GET', '/api/groups/01GPONE001/members'],
    ['GET', '/api/groups/01GPONE001/spaces'],
    ['POST', '/api/groups/01GPONE001/members', { userIds: ['01FXDAVE01'] }],
    ['PATCH', '/api/groups/01GPONE001/members/01FXDAVE01', { admin: true }],
    ['DELETE', '/api/groups/01GPONE001/members/01FXDAVE01'],
    ['POST', `${G}/members`, { userIds: ['01FXDAVE01'] }],
    ['PATCH', `${G}/members/01FXDAVE01`, { admin: true }],
    ['DELETE', `${G}/members/01FXDAVE01`],
    ['GET', `${G}/spaces`],
    ['POST', `${G}/members/batch`, { rows: [{ user: 'dave' }], dryRun: true }],
    ['DELETE', '/api/admin/groups/01GPONE001'],
    ['GET', '/api/admin/mail'],
    ['PUT', '/api/admin/mail', { host: 'smtp.example.test' }],
    ['POST', '/api/admin/mail/test', { to: 'a@example.test' }],
    ['GET', '/api/admin/security'],
    ['PUT', '/api/admin/security', { captcha: { siteKey: 'k' } }],
    ['GET', '/api/admin/provider-templates'],
    ['GET', '/api/admin/providers'],
    ['POST', '/api/admin/providers', { slug: 'other', kind: 'oidc', name: 'Other' }],
    ['PATCH', '/api/admin/providers/other', { name: 'Other 2' }],
    ['POST', '/api/admin/providers/company/check'],
    ['POST', '/api/admin/providers/company/test'],
    ['GET', '/api/admin/providers/company/test'],
    ['POST', '/api/admin/providers/campus/saml/rotate'],
    ['DELETE', '/api/admin/providers/campus/saml/rotate'],
    ['POST', '/api/admin/providers/campus/saml/rotate'],
    ['POST', '/api/admin/providers/campus/saml/rotate/finish', { force: true }],
    ['DELETE', '/api/admin/providers/other'],
    ['GET', '/api/admin/audit'],
    ['GET', '/api/admin/audit/kinds'],
    ['GET', '/api/admin/links'],
    ['PUT', '/api/admin/links', { rev: fx.data.admin.links.rev, links: fx.data.admin.links.links }],
    ['GET', '/api/admin/ip-places'],
    // Saved as they are: nothing changes and nothing is fetched.
    ['PUT', '/api/admin/ip-places', { settings: fx.data.admin.ipPlaces.settings }],
    // Of the fixtures only: on a server both would reach the network.
    ['POST', '/api/admin/ip-places/update'],
    ['POST', '/api/admin/ip-places/test', { settings: fx.data.admin.ipPlaces.settings }],
    // The details only answer while they are switched on.
    [
      'POST',
      '/api/admin/audit/A00000001/ip-details',
      () => {
        fx.data.admin.ipPlaces.settings.online.on = true
        return undefined
      },
    ],
    ['POST', '/api/admin/audit/purge?dry_run=true', { category: 'all' }],
    ['POST', '/api/admin/audit/purge', { category: 'reads', before: '2000-01-01' }],
    ['GET', '/api/admin/third-party/policy'],
    ['GET', '/api/admin/third-party/apps'],
    ['GET', '/api/admin/tokens'],
    ['DELETE', '/api/admin/tokens/01TK000001'],
    ['POST', '/api/admin/tokens/revoke', { all: true }],
    ['GET', '/api/admin/grants'],
    ['DELETE', '/api/admin/grants/01GR000001'],
    ['POST', '/api/admin/third-party/disconnect', { app: 'app.example' }],
    ['GET', '/api/admin/daily'],
    [
      'PUT',
      '/api/admin/daily/apis/quotes',
      {
        id: 'quotes',
        name: 'Quotes',
        lang: 'en',
        url: 'https://example.org/q',
        text: 'q',
        source: '',
        author: '',
        link: '',
        refresh: 'daily',
        refreshMinutes: 0,
        skipNew: true,
        rps: 1,
        enabled: true,
        headers: [],
      },
    ],
    ['POST', '/api/admin/daily/try', { api: {}, lang: 'en', date: '2026-11-20' }],
    ['PUT', '/api/admin/daily/lines', { lang: 'en', text: 'one\ttwo\nthree', format: 'lines' }],
    ['GET', '/api/admin/daily/lines?lang=en'],
    ['POST', '/api/admin/daily/lines/preview', { text: 'one', format: 'lines' }],
    ['DELETE', '/api/admin/daily/lines?lang=en'],
    ['DELETE', '/api/admin/daily/apis/quotes'],
    ['PUT', '/api/admin/daily/providers/hitokoto', { enabled: true }],
    ['DELETE', `/api/users/01FXDAVE01`],
  ]
}
