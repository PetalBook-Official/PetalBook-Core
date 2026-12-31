// The fixtures cannot drift from the server: every answer a fixture route gives is compared with the shape the real
// server's answers were recorded with (recorded/shapes.json, written by the contract suite). A key the server does
// not send, a key it sends that the fixture lacks, or another type, fails here. A route with no probe fails too, so
// a new route cannot skip the check. What a test writes by hand with `fx.reply` or `fx.fail` (an exact answer or a
// refusal) is not compared: it says what that test needs, whatever the server does.
// @ts-expect-error TS2591: Node's own module; the web app has no Node typings, and the test runs in Node.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { misfits, routeOf, type Shape } from '../contractShapes'
import { addNotification, addToken, approveApp, withAuthorizationServer } from './data/area'
import { seedDrop } from './data/drop'
import { seedTodos } from './data/todos'
import { makeZip } from './zip'
import { githubInstallations, githubProvider, githubProviderMore, leaveRepository } from './data/connections'
import { addGroup, addPerson, foreignSpace, openedSpace } from './data/scenes'
import { DEMO_MEMBER } from './data/people'
import { match } from './kit'
import { EMAIL_CODE } from './routes/auth'
import { ADMIN_UNRECORDED, adminProbes } from './probesAdmin'
import { createFixtureServer, type FixtureServer } from './server'

const recorded = JSON.parse(readFileSync('src/api/fixtures/recorded/shapes.json', 'utf8')) as Record<string, Shape>

// Where the recorded shape of a route may be: the real run used the space's own id or the word "default".
function shapeFor(method: string, path: string, status: number): Shape | undefined {
  // Every change of a page's people answers as GET …/sharing does, whose shape was recorded in more scenes.
  const people = /^(.*\/sharing)\/(people|invited)\b/.exec(path)
  if (people && status === 200) return shapeFor('GET', people[1], status)
  const parts = routeOf(path).split('/')
  const last = parts.length - 1
  const tries = [
    parts,
    parts.map((p, i) => (i === 3 ? '{}' : p)),
    parts.map((p, i) => (i === last ? '{}' : p)),
    parts.map((p, i) => (i === 3 || i === last ? '{}' : p)),
  ]
  for (const t of tries) {
    const shape = recorded[`${method} ${t.join('/')} ${status}`]
    if (shape !== undefined) return shape
  }
  return undefined
}

// A map by name or id (what a run made up) is recorded without its keys: compare nothing inside it.
function pruned(shape: Shape, v: unknown): [Shape, unknown] {
  if (Array.isArray(shape)) {
    if (!Array.isArray(v) || !shape.length) return [shape, v]
    const out = v.map((e) => pruned(shape[0], e))
    return [[out[0]?.[0] ?? shape[0]], out.map((o) => o[1])]
  }
  if (typeof shape === 'object' && v !== null && typeof v === 'object' && !Array.isArray(v) && !('$or' in shape)) {
    if (Object.keys(shape).some((k) => k.includes('{run}') || k.includes('{id}'))) return [{}, {}]
    const s: Record<string, Shape> = {}
    const o: Record<string, unknown> = {}
    for (const [k, sub] of Object.entries(shape)) {
      const name = k.endsWith('?') ? k.slice(0, -1) : k
      if (!(name in v)) {
        s[k] = sub
        continue
      }
      const value = (v as Record<string, unknown>)[name]
      // A page's header and its properties are whatever the person wrote: every run has other keys.
      const open = (name === 'meta' || name === 'props') && typeof value === 'object' && value !== null
      const [ps, pv] = open ? [{}, {}] : pruned(sub, value)
      s[k] = ps
      o[name] = pv
    }
    for (const k of Object.keys(v)) if (!(k in o)) o[k] = (v as Record<string, unknown>)[k]
    return [s, o]
  }
  return [shape, v]
}

// What the fixtures say that the server does not say yet: the labels of a daily option keyed by registry tag
// (docs/api.md, "Languages"), where the server still has `zh` and `en`, and what other parts of the contract name. They
// are not recorded until the server sends them; each goes when it is.
const AHEAD: RegExp[] = [
  /^(GET|PUT|DELETE|POST) \/api\/admin(\/tenants\/\{\})?\/daily[\w/{}-]* 200: \$\.providers\[\d+\]\.options\[\d+\]\.values\[\d+\]\.label\.(en|zh): missing$/,
  /^(GET|PUT|DELETE|POST) \/api\/admin(\/tenants\/\{\})?\/daily[\w/{}-]* 200: \$\.providers\[\d+\]\.options\[\d+\]\.values\[\d+\]\.label\.(en-US|zh-CN): a new key$/,
]
// The client a sign-in and a feedback item keep (docs/api.md, "Client information").
AHEAD.push(
  /^GET \/api\/users\/\{\}\/sessions 200: \$\.sessions\[\d+\]\.client[\w.]*: a new key$/,
  /\/feedback[\w/{}-]* 200: [$.\w[\]]*diagnostics\.client[\w.]*: a new key$/,
)
// The contract server sends no mail, so no invitation of it can be sent again.
AHEAD.push(/\/sharing[\w/{}]* 200: \$\.invited\[\d+\]\.resend: string, recorded null$/)
// Where a job is, when its last run began, and why it failed (docs/api.md, "Jobs").
AHEAD.push(/^GET \/api\/admin\/jobs 200: \$\.items\[\d+\]\.(step|started|code|retryable): a new key$/)
// The places of addresses (docs/api.md), until the server's own contract run records them.
AHEAD.push(/^GET \/api\/admin\/audit 200: \$\.(items\[\d+\]\.place|places): a new key$/)
// No day is told while nothing is asked (docs/api.md, "The storage policy"), where the recorded server still says null.
AHEAD.push(/^GET \/api\/admin\/storage 200: \$\.remotes\.since: missing$/)
// Who limits AI apps and tokens (docs/api.md, "AI apps and tokens"), until the server's own contract run records it: the
// two keys of `features`, and the setting that holds a list of apps, which the recorded answers know no shape for.
AHEAD.push(
  /^GET \/api\/settings 200: \$\.features\.(ai\.access|tokens\.access): a new key$/,
  /^GET \/api\/settings 200: \$\.features\.features\.(mcp|tokens): missing$/,
  /^GET \/api\/admin(\/tenants\/\{\})?\/settings 200: \$\.settings\[\d+\]\.(effective|site\.value)\.(mode|allow|block): a new key$/,
  /^GET \/api\/admin\/tenants\/\{\}\/settings 200: \$\.settings\[\d+\]\.(effective|site\.value)\.(forgot|invite|login|register|setup): missing$/,
)
const isAhead = (line: string) => AHEAD.some((re) => re.test(line))

const OPEN_ORG = '01TNOPEN01'
const OPEN_SPACE = '01FSOPEN01'

const SHARED_SPACE = '01FSHARED1'
const SHARED_PAGE = '01FPSHARE1'
const SHARED = `/api/shared/${SHARED_SPACE}/${SHARED_PAGE}`
// A page of somebody else's space that olive opened by its link; the space's manager is the signed-in person for the
// first calls (the fixture has one caller), and nobody's of it when they open the link themselves.
function sharedPageScene(fx: FixtureServer): () => undefined {
  return () => {
    const s = foreignSpace(fx)
    Object.assign(s.info, { id: SHARED_SPACE, role: 'owner', permissions: ['read', 'members', 'manage'] })
    const olive = fx.data.auth.users.find((u) => u.username === 'olive')!
    s.pages.push({
      id: SHARED_PAGE,
      folder: '',
      file: 'Shared.md',
      meta: { title: 'Shared' },
      body: '![](/assets/a.png)',
      updated: 0,
    })
    const link = { id: '01FLSHARE1', key: 'k', ends: null }
    const openers = [{ user: olive.id, at: 0, link: link.id, blocked: false }]
    s.pageSharing = { [SHARED_PAGE]: { who: 'anyone', link, openers } }
    return undefined
  }
}

// The body is made when the call is, since an earlier call changes the rev.
type Call = [method: string, path: string, body?: unknown | (() => unknown)]

// Every fixture route, called the way a page calls it, on data that has something in it.
function probes(fx: FixtureServer): Call[] {
  const space = fx.data.spaces[0]
  const page = space.pages.find((p) => p.folder === '工作') ?? space.pages[0]
  const other = space.pages.find((p) => p.id !== page.id && p.folder === page.folder) ?? space.pages[1]
  const P = `/api/spaces/default/pages/${page.id}`
  const olive = fx.data.auth.users.find((u) => u.username === 'olive')!
  const group = fx.data.admin.groups[0]
  const rev = () => fx.call('GET', P).body.rev as string
  const sharedRev = () => fx.call('GET', SHARED).body.rev as string
  const meta = () => fx.call('GET', P).body.meta as Record<string, unknown>
  return [
    ['POST', '/api/app/signin', { client: 'ios', os: 'ios', deviceName: 'A phone' }],
    ...adminProbes(fx),
    ['GET', '/api/session'],
    ['GET', '/api/meta'],
    ['GET', '/api/settings'],
    ['GET', '/api/notifications/unread'],
    ['GET', '/api/prefs'],
    ['GET', '/api/spaces/default/daily'],
    ['GET', '/api/spaces/default/checks'],
    [
      'POST',
      '/api/spaces/default/attachments/cleanup',
      { paths: ['assets/a/old.png', 'assets/a/none.png'], dryRun: true },
    ],
    ['POST', '/api/spaces/default/attachments/cleanup', { all: true }],
    ['GET', '/api/spaces/default/attachments/removed'],
    ['GET', '/api/spaces/default/attachments/auto-cleanup'],
    ['PUT', '/api/spaces/default/attachments/auto-cleanup', { enabled: true, days: 20 }],
    ['POST', '/api/spaces/default/attachments/restore', { paths: ['assets/a/old.png'] }],
    ['GET', '/api/spaces/default/publishing'],
    [
      'PUT',
      '/api/spaces/default/publishing',
      {
        site: true,
        githubPages: null,
        slug: 'probe',
        title: 'Probe',
        home: null,
        fields: ['tags'],
        showFolders: false,
        index: false,
        theme: 'default',
      },
    ],
    ['GET', '/api/spaces/default/export/plan?folder=%E5%B7%A5%E4%BD%9C&format=md'],
    ['POST', '/api/spaces/default/import?folder=Probe'],
    ['GET', '/api/spaces/default/export/plan?folder=&format=site'],
    ['GET', `/api/spaces/default/export/plan?page=${page.id}&format=html`],
    // The person's exports made in the background: made, listed, read, downloaded once ready, and deleted.
    ['POST', '/api/spaces/default/exports', { folder: '', format: 'md' }],
    ['POST', '/api/account/export'],
    // Deleting one's own account: the preview (the request ends the session, so it is made by the contract suite only).
    ['GET', '/api/account/deletion'],
    ['GET', '/api/exports'],
    ['GET', '/api/exports/01EXPROBE'],
    ['GET', '/api/exports/01EXPROBE/download'],
    ['DELETE', '/api/exports/01EXPROBE'],
    ['GET', '/api/spaces/default/publishing/name?name=probe'],
    ['GET', '/api/spaces/default/publishing/name?name=probe-other'],
    ['GET', '/api/spaces/default/publishing/name?name=Bad%20Name'],
    ['PUT', `${P}/publish`, { publish: true }],
    ['GET', '/api/spaces/default/publishing'],
    ['GET', P],
    ['GET', '/api/auth/providers'],
    ['POST', '/api/auth/discover', { email: 'tang@nowhere.example' }],
    ['POST', '/api/auth/email/begin', { email: 'admin@example.test' }],
    ['POST', '/api/auth/email/finish', { email: 'admin@example.test', code: EMAIL_CODE }],
    [
      'POST',
      '/api/auth/email/signup',
      () => {
        fx.data.auth.emailSignups['probe-ticket'] = { email: 'probe.signup@nowhere.example', expires: Infinity }
        return { ticket: 'probe-ticket', acceptTerms: true }
      },
    ],
    ['GET', '/api/captcha'],
    // one's own sign-ins (the first request names the session it is made with)
    ['GET', '/api/account/sessions'],
    [
      'DELETE',
      '/api/account/sessions/probe',
      () => {
        const me = fx.data.auth.signedIn!
        const at = '2026-12-01T00:00:00Z'
        fx.data.admin.people[me]!.sessions.push({
          id: 'probe',
          userAgent: '',
          method: 'password',
          created: at,
          lastUsed: at,
        })
      },
    ],
    ['DELETE', '/api/account/sessions'],
    ['GET', '/api/spaces/default/publishing/traffic'],
    ['GET', '/api/account'],
    // blocking, and an invitation that waits
    ['POST', '/api/account/blocks', { user: '@olive' }],
    ['PUT', `/api/account/blocks/${olive.id}`, {}],
    ['GET', '/api/account/blocks'],
    ['DELETE', `/api/account/blocks/${olive.id}`],
    ...['GET', 'POST', 'DELETE'].map((method): Call => {
      const invite = () => {
        fx.data.area.spaceInvites = [
          {
            space: '01FSINVITE',
            name: '邀请',
            userId: fx.data.auth.signedIn!,
            role: 'editor',
            by: olive.id,
            at: '2026-12-01T00:00:00Z',
          },
        ]
        return undefined
      }
      return [method, `/api/account/space-invites${method === 'GET' ? '' : '/01FSINVITE'}`, invite]
    }),
    ['GET', '/api/account/links'],
    ['GET', '/api/spaces'],
    ['POST', '/api/spaces', { name: '另一个空间' }],
    ['PUT', '/api/session/tenant', { tenant: '0000000000' }],
    ['PATCH', '/api/spaces/default', { name: '我的笔记' }],
    ['DELETE', '/api/spaces/default'],
    // pages
    ['GET', `/api/search?q=${encodeURIComponent(page.meta.title as string)}`],
    ['GET', '/api/spaces/default/pages'],
    ['GET', '/api/spaces/default/pages?folder=%E5%B7%A5%E4%BD%9C&props=1'],
    ['GET', '/api/spaces/default/pages?body=1&limit=3&sort=title'],
    ['GET', '/api/spaces/default/pages/groups?key=status&folder=%E5%B7%A5%E4%BD%9C'],
    ['POST', '/api/spaces/default/pages', { folder: '工作', meta: { title: '新的一页', tags: ['a'] }, body: 'x\n' }],
    ['GET', P],
    ['PUT', P, () => ({ baseRev: rev(), meta: meta(), body: '改过的正文\n' })],
    ['PATCH', `${P}/props`, () => ({ baseRev: rev(), set: { status: 'doing' } })],
    ['POST', `${P}/move`, { folder: '工作' }],
    ['PUT', `${P}/draft`, () => ({ prev: '', baseRev: rev(), meta: meta(), body: '草稿\n' })],
    ['GET', P],
    ['POST', `${P}/commit`, () => ({ version: fx.data.spaces[0].drafts[page.id]?.version })],
    ['PUT', `${P}/draft`, () => ({ prev: '', baseRev: rev(), meta: meta(), body: '又一份草稿\n' })],
    ['DELETE', `${P}/draft`],
    ['POST', `${P}/assets?name=a.png`],
    ['POST', '/api/spaces/default/pages/batch', { op: 'move', ids: [other.id], folder: '工作' }],
    ['POST', '/api/spaces/default/pages/batch', { op: 'set', ids: [other.id], key: 'note', value: '备注' }],
    ['POST', '/api/spaces/default/pages/batch', { op: 'tags', ids: [other.id], add: ['新'], remove: ['旧'] }],
    // folders, tags, appearance
    ['GET', '/api/spaces/default/tree'],
    ['GET', '/api/spaces/default/tenant'],
    // A space open to the organization the person acts in; the organization goes again with the last call.
    [
      'GET',
      '/api/spaces/open',
      () => {
        const { admin, auth } = fx.data
        admin.tenants.push({ ...admin.tenants[0], id: OPEN_ORG, slug: 'open', name: 'Open', default: false })
        admin.members[OPEN_ORG] = [
          {
            userId: auth.signedIn!,
            role: 'member',
            via: 'created',
            state: 'active',
            emergency: false,
            joined: '2026-11-01T00:00:00Z',
          },
        ]
        auth.currentTenant = OPEN_ORG
        const opened = openedSpace(fx, OPEN_ORG)
        opened.info.id = OPEN_SPACE
        opened.info.permissions = ['members']
      },
    ],
    ['GET', `/api/spaces/${OPEN_SPACE}`],
    ['GET', `/api/spaces/${OPEN_SPACE}/sharing`],
    ['PUT', `/api/spaces/${OPEN_SPACE}/sharing`, { who: 'members', access: '' }],
    ['PUT', `/api/spaces/${OPEN_SPACE}/added`],
    [
      'DELETE',
      `/api/spaces/${OPEN_SPACE}/added`,
      () => {
        const { admin, auth } = fx.data
        admin.tenants = admin.tenants.filter((t) => t.id !== OPEN_ORG)
        delete admin.members[OPEN_ORG]
        auth.currentTenant = undefined
      },
    ],
    // One page and its link: the person's own page, and one of somebody else's that they opened (SHARED_*).
    ['PUT', `${P}/sharing`, { who: 'anyone', access: 'read' }],
    ['GET', `${P}/sharing`],
    ['PATCH', `${P}/sharing/link`, { ends: '2030-01-01T00:00:00Z' }],
    ['POST', `${P}/sharing/link/renew`],
    ['GET', `/api/spaces/${SHARED_SPACE}/pages/${SHARED_PAGE}/sharing/opened`, sharedPageScene(fx)],
    ['PUT', `/api/spaces/${SHARED_SPACE}/pages/${SHARED_PAGE}/sharing/blocked/${olive.id}`],
    ['DELETE', `/api/spaces/${SHARED_SPACE}/pages/${SHARED_PAGE}/sharing/blocked/${olive.id}`],
    // The whole space by its link, as its owner has it.
    [
      'PATCH',
      `/api/spaces/${SHARED_SPACE}/sharing/link`,
      () => {
        const shared = fx.data.spaces.find((s) => s.info.id === SHARED_SPACE)!
        const link = { id: '01FLSHARE2', key: 'k', ends: null }
        shared.access = 'linkRead'
        shared.sharing = { link, openers: [{ user: olive.id, at: 0, link: link.id, blocked: false }] }
        return { ends: '2030-01-01T00:00:00Z' }
      },
    ],
    ['GET', `/api/spaces/${SHARED_SPACE}/sharing/opened`],
    ['PUT', `/api/spaces/${SHARED_SPACE}/sharing/blocked/${olive.id}`],
    ['DELETE', `/api/spaces/${SHARED_SPACE}/sharing/blocked/${olive.id}`],
    ['POST', `/api/spaces/${SHARED_SPACE}/sharing/link/renew`],
    [
      'DELETE',
      `/api/shared/${SHARED_SPACE}/me`,
      () => {
        const { sharing } = fx.data.spaces.find((s) => s.info.id === SHARED_SPACE)!
        sharing!.openers = [{ user: fx.data.auth.signedIn!, at: 0, link: '01FLSHARE2', blocked: false }]
      },
    ],
    [
      'POST',
      '/api/links/01FLSHARE1/open',
      () => {
        const shared = fx.data.spaces.find((s) => s.info.id === SHARED_SPACE)!
        Object.assign(shared.info, { role: '', permissions: [] })
        return { key: 'k' }
      },
    ],
    ['GET', '/api/shared'],
    ['GET', `/api/shared/${SHARED_SPACE}/${SHARED_PAGE}`],
    ['GET', `/api/shared/${SHARED_SPACE}/${SHARED_PAGE}/state`],
    ['GET', `/api/shared/${SHARED_SPACE}/${SHARED_PAGE}/files/assets/a.png`],
    ['DELETE', `/api/shared/${SHARED_SPACE}/${SHARED_PAGE}/me`],
    // People by name and addresses invited to the person's own page, and that page of somebody else's edited.
    ['GET', `${P}/sharing/find?q=olive`],
    ['POST', `${P}/sharing/people`, { people: [{ id: olive.id }, { email: 'sam@example.org' }], access: 'read' }],
    ['PATCH', `${P}/sharing/people/${olive.id}`, { access: 'edit' }],
    ['DELETE', `${P}/sharing/people/${olive.id}`],
    [
      'PATCH',
      `${P}/sharing/invited/01FINVITE1`,
      () => {
        space.pageSharing![page.id].invited![0].id = '01FINVITE1'
        return { access: 'edit' }
      },
    ],
    [
      'POST',
      `${P}/sharing/invited/01FINVITE1/resend`,
      () => void (space.pageSharing![page.id].invited![0].at = Date.now() - 3600_000),
    ],
    ['DELETE', `${P}/sharing/invited/01FINVITE1`],
    [
      'POST',
      `${SHARED}/accept`,
      () => {
        const me = fx.data.auth.users.find((u) => u.id === fx.data.auth.signedIn)!
        Object.assign(me, { email: me.email || 'me@example.org', emailVerified: true })
        const at = Date.now()
        const one = { id: '01FINVITE2', email: me.email, at, sent: 1, expires: at + 864e5, by: olive.id }
        const s = fx.data.spaces.find((x) => x.info.id === SHARED_SPACE)!
        s.pageSharing![SHARED_PAGE].invited = [{ ...one, access: 'read' }]
      },
    ],
    ['DELETE', `${SHARED}/accept`],
    [
      'PUT',
      SHARED,
      () => {
        const s = fx.data.spaces.find((x) => x.info.id === SHARED_SPACE)!
        const me = fx.data.auth.signedIn!
        s.pageSharing![SHARED_PAGE].people = [{ user: me, access: 'edit', at: 0, by: olive.id }]
        return { baseRev: sharedRev(), body: 'Words' }
      },
    ],
    ['PUT', `${SHARED}/draft`, () => ({ prev: '', baseRev: sharedRev(), body: 'A draft' })],
    ['GET', SHARED],
    ['POST', `${SHARED}/commit`, () => ({ version: fx.call('GET', SHARED).body.draft.version })],
    ['POST', `${SHARED}/assets?name=a.txt`, 'words'],
    ['PUT', `${SHARED}/draft`, () => ({ prev: '', baseRev: sharedRev(), body: 'Another draft' })],
    ['DELETE', `${SHARED}/draft`],
    ['PUT', '/api/spaces/default/pin'],
    ['DELETE', '/api/spaces/default/pin'],
    ['POST', '/api/spaces/default/folders', { path: '新文件夹' }],
    ['POST', '/api/spaces/default/folders/move', { from: '新文件夹', to: '改名文件夹' }],
    ['PUT', '/api/spaces/default/folders/type', { folder: '工作', type: 'task' }],
    // A value its type's field does not take: every page is refused, none changed (422, with the pages named).
    ['POST', '/api/spaces/default/pages/batch', { op: 'set', ids: [other.id], key: 'status', value: '没有这一项' }],
    ['PUT', '/api/spaces/default/folders/style', { folder: '工作', icon: 'flower', color: 'pink' }],
    // Folder pins: the page moved into 工作 above is pinned, listed first, put in order and unpinned.
    ['POST', '/api/spaces/default/folders/pins', () => ({ folder: '工作', pin: other.id })],
    ['GET', '/api/spaces/default/pages?folder=%E5%B7%A5%E4%BD%9C&pins=first'],
    [
      'PUT',
      '/api/spaces/default/folders/pins',
      () => ({
        folder: '工作',
        baseRev: (
          fx.handle('GET', '/api/spaces/default/pages?folder=%E5%B7%A5%E4%BD%9C&pins=first').body as { pinsRev: string }
        ).pinsRev,
        pins: [other.id],
      }),
    ],
    ['POST', '/api/spaces/default/folders/pins', () => ({ folder: '工作', unpin: other.id })],
    ['DELETE', '/api/spaces/default/folders?path=%E6%94%B9%E5%90%8D%E6%96%87%E4%BB%B6%E5%A4%B9'],
    ['GET', '/api/spaces/default/appearance'],
    ['GET', '/api/spaces/default/sources'],
    ['PUT', '/api/spaces/default/sources/presets', { presets: ['书'] }],
    ['GET', '/api/spaces/default/tags'],
    ['PUT', '/api/spaces/default/tags/%E9%9A%8F%E7%AC%94', { color: 'rose' }],
    // The page made above is the only one with the tag `a`.
    ['POST', '/api/spaces/default/tags/rename', { from: 'a', to: 'b', pages: 1 }],
    ['DELETE', '/api/spaces/default/tags?tag=b&pages=1'],
    // types, templates, favorites, views
    ['GET', '/api/spaces/default/types'],
    [
      'PUT',
      '/api/spaces/default/types/task',
      { title: '任务', fields: [{ key: 'status', kind: 'select', options: ['todo', 'done'] }] },
    ],
    ['DELETE', '/api/spaces/default/types/memo'],
    ['GET', '/api/spaces/default/templates'],
    [
      'PUT',
      '/api/spaces/default/templates/%E6%97%A5%E8%AE%B0',
      { baseRev: '', meta: { title: '日记' }, body: '今天\n' },
    ],
    ['PUT', '/api/spaces/default/templates/defaults', { folder: '工作', template: '日记' }],
    ['DELETE', '/api/spaces/default/templates/%E6%97%A5%E8%AE%B0?baseRev=x'],
    ['GET', '/api/spaces/default/favorites'],
    ['POST', '/api/spaces/default/favorites', { kind: 'page', target: page.id }],
    ['PUT', '/api/spaces/default/favorites/order', { items: [{ kind: 'page', target: page.id }] }],
    ['DELETE', `/api/spaces/default/favorites?kind=page&target=${page.id}`],
    ['GET', '/api/spaces/default/views?folder=%E5%B7%A5%E4%BD%9C'],
    [
      'PUT',
      '/api/spaces/default/views',
      () => ({
        folder: '工作',
        baseRev: fx.call('GET', '/api/spaces/default/views?folder=%E5%B7%A5%E4%BD%9C').body.rev,
        views: [{ name: '全部', layout: 'list' }],
      }),
    ],
    ['POST', '/api/spaces/default/reindex'],
    // signing in
    ['POST', '/api/login', { identifier: 'admin', password: 'x' }],
    // Carrying the session to the host an organization is served at.
    [
      'POST',
      '/api/session/handoff',
      () => {
        fx.data.auth.tenantHosts.probe = 'docs.probe.example'
        return { host: 'docs.probe.example' }
      },
    ],
    ['POST', '/api/logout'],
    ['POST', '/api/setup', { token: 't', name: 'First', password: 'a-long-password' }],
    ['POST', '/api/invites/check', { token: 'inv' }],
    ['POST', '/api/invites/accept', { token: 'inv', name: 'Dave', password: 'a-long-password' }],
    [
      'POST',
      '/api/invites/code/begin',
      () => {
        fx.data.auth.invite!.fill = { name: '', email: 'wu@acme.example' }
        fx.data.auth.invite!.proof = 'code'
        return { token: 'inv' }
      },
    ],
    ['POST', '/api/invites/code/finish', { token: 'inv', code: EMAIL_CODE }],
    ['POST', '/api/auth/oidc/company/start', { intent: 'login' }],
    ['POST', '/api/auth/passkey/begin', {}],
    ['POST', '/api/auth/passkey/finish?ceremony=c&return=%2F', { id: 'cred' }],
    ['GET', '/api/session/reverify'],
    ['POST', '/api/session/reverify/password', { password: 'x' }],
    ['POST', '/api/session/reverify/passkey/begin', {}],
    ['POST', '/api/session/reverify/passkey/finish?ceremony=c', { id: 'cred' }],
    ['POST', '/api/session/reverify/email/begin', {}],
    [
      'POST',
      '/api/session/reverify/signin/start',
      () => {
        fx.data.auth.reverify!.methods = ['signin']
        fx.data.auth.reverify!.signin = [
          { slug: 'company', name: 'Company SSO', icon: 'preset:google', start: '/api/auth/oidc/company/start' },
        ]
        return { provider: 'company', purpose: 'password' }
      },
    ],
    ['POST', '/api/session/reverify/email/finish', { code: '123456' }],
    ['POST', '/api/session/verify/passkey/begin', {}],
    ['POST', '/api/session/verify/passkey/finish?ceremony=c', { id: 'cred' }],
    ['POST', '/api/login', { identifier: 'admin', password: 'x' }],
    // An organization that asks for single sign-on and offers the emergency entry; the entry opens its administration.
    [
      'POST',
      '/api/session/emergency/begin',
      () => {
        const me = fx.data.auth.signedIn!
        const id = '01TNEMERG1'
        if (!fx.data.admin.tenants.some((t) => t.id === id))
          fx.data.admin.tenants.push({
            ...fx.data.admin.tenants[0],
            id,
            slug: 'emerg',
            name: 'Emerg',
            default: false,
            origin: 'admin',
          })
        fx.data.admin.members[id] = [
          {
            userId: me,
            role: 'admin',
            via: 'created',
            state: 'active',
            emergency: true,
            joined: '2026-11-01T00:00:00Z',
          },
        ]
        fx.data.auth.gates = { [id]: { code: 'tenant_sso_required', methods: ['sso'], emergency: true } }
        return { tenant: id }
      },
    ],
    ['POST', '/api/session/emergency/finish?ceremony=c', { id: 'cred' }],
    ['GET', '/api/meta', () => void delete fx.data.auth.gates],
    ['POST', '/api/account/passkeys/begin', { name: 'Key' }],
    ['POST', '/api/account/passkeys/finish?ceremony=c', { id: 'cred' }],
    ['GET', '/api/register'],
    [
      'POST',
      '/api/register',
      { name: 'Tang', email: 'tang@example.test', password: 'a-long-password', acceptTerms: true },
    ],
    ['POST', '/api/register/confirm', { token: 'tok' }],
    // The waiting page of a sign-up that asked to join (3.6 d5): its request is made here, as a confirmation makes one.
    [
      'POST',
      '/api/register/request',
      () => {
        fx.data.auth.joinWaiting.jtok = {
          state: 'pending',
          tenant: { slug: 'acme', name: 'Acme' },
          email: 'joiner@acme.example',
          created: '2026-11-20T08:00:00Z',
          expires: '2026-12-20T08:00:00Z',
          decidedAt: null,
        }
        return { token: 'jtok' }
      },
    ],
    ['POST', '/api/register/request/withdraw', { token: 'jtok' }],
    ['POST', '/api/password/forgot', { login: 'admin' }],
    ['POST', '/api/password/reset/check', { token: 'tok' }],
    ['POST', '/api/password/reset', { token: 'tok', password: 'a-long-password' }],
    ['POST', '/api/email/confirm', { token: 'tok' }],
    ['GET', '/api/oauth/consent?req=r1'],
    ['POST', '/api/oauth/consent', { req: 'r1', approve: true }],
    ['DELETE', P],
    ['DELETE', '/api/spaces/default/pages/NOPE'],
    // the platforms a space is stored on
    ['GET', '/api/account/links'],
    ['POST', '/api/account/links/github/start', { purpose: 'repos', return: '/' }],
    ['GET', '/api/account/links/github/owners'],
    ['GET', '/api/account/links/github/repos?installation=5001'],
    ['DELETE', '/api/account/leftovers/github/880100000'],
    ['DELETE', '/api/account/links/link-github/repos'],
    ['GET', '/api/admin/providers'],
    ['GET', '/api/admin/providers/github'],
    ['PUT', '/api/admin/providers/github', { appId: '1', privateKey: 'k', clientId: 'c', clientSecret: 's' }],
    ['POST', '/api/admin/providers/github/check', {}],
    ['POST', '/api/admin/providers/github/manifest', { organization: 'acme' }],
    ['POST', '/api/admin/providers/github/manifest/retry', {}],
    // the GitHub installations of their owners: the person's own and the organization's
    ['GET', '/api/account/github/installations'],
    ['POST', '/api/account/github/install', { return: '/' }],
    ['GET', '/api/account/github/installations/5101/spaces'],
    ['GET', '/api/account/github/installations/5101/repos'],
    ['DELETE', '/api/account/github/installations/5101'],
    ['GET', '/api/admin/github/installations'],
    ['POST', '/api/admin/github/install', { account: 'kazuhahub', return: '/' }],
    ['GET', '/api/admin/github/installations/5001/spaces'],
    ['GET', '/api/admin/github/installations/5001/repos'],
    ['DELETE', '/api/admin/github/installations/5001'],
    ['DELETE', '/api/admin/providers/github'],
    [
      'POST',
      '/api/admin/providers',
      { id: 'gl', type: 'gitlab', host: 'gl.example', clientId: 'c', clientSecret: 's' },
    ],
    ['GET', '/api/admin/providers/gl'],
    ['PATCH', '/api/admin/providers/gl', { name: 'GL' }],
    ['POST', '/api/admin/providers/gl/check', {}],
    ['DELETE', '/api/admin/providers/gl'],
    // the person's own account (as the administrator, who the probes above may have signed out)
    ['POST', '/api/login', { identifier: 'admin', password: 'x' }],
    ['PATCH', '/api/account', { name: '新名字' }],
    ['PUT', '/api/account/avatar', { from: { provider: 'github' } }],
    ['GET', `/api/avatars/users/${fx.data.auth.users[0].id}`],
    ['DELETE', '/api/account/avatar'],
    ['PUT', `/api/admin/tenants/${fx.data.admin.tenants[0].id}/logo`],
    ['GET', `/api/avatars/tenants/${fx.data.admin.tenants[0].id}`],
    ['DELETE', `/api/admin/tenants/${fx.data.admin.tenants[0].id}/logo`],
    ['PUT', `/api/spaces/${fx.data.spaces[0].info.id}/icon`, { emoji: '🌸' }],
    ['PUT', `/api/spaces/${fx.data.spaces[0].info.id}/icon`],
    ['GET', `/api/avatars/spaces/${fx.data.spaces[0].info.id}`],
    ['DELETE', `/api/spaces/${fx.data.spaces[0].info.id}/icon`],
    ['POST', '/api/session/reverify/password', { password: 'x', purpose: 'password' }],
    ['POST', '/api/account/password', { new: 'a-long-password' }],
    ['DELETE', '/api/account/links/id1'],
    ['POST', '/api/account/links/company/start', { purpose: 'signin', return: '/settings' }],
    ['PATCH', '/api/account/passkeys/pk1', { name: 'Phone' }],
    ['DELETE', '/api/account/passkeys/pk1'],
    ['POST', '/api/account/emails', { email: 'second@example.test' }],
    ['POST', '/api/account/emails/verify', { email: 'second@example.test' }],
    ['POST', '/api/account/emails/primary', { email: 'third@example.test' }],
    ['DELETE', '/api/account/emails/second%40example.test'],
    ['POST', '/api/account/email/verify', {}],
    ['GET', '/api/account/usage'],
    ['GET', '/api/account/usage/spaces'],
    ['GET', '/api/account/tokens'],
    ['POST', '/api/account/tokens', { name: 'n', spaces: ['default'], access: 'read' }],
    ['DELETE', '/api/account/tokens/token1'],
    ['GET', '/api/account/grants'],
    ['PATCH', '/api/account/grants/grant1', { access: 'read' }],
    ['DELETE', '/api/account/grants/grant1'],
    ['DELETE', '/api/account/grants'],
    ['GET', '/api/spaces/default/ai'],
    ['PUT', '/api/spaces/default/ai/access', { value: 'read' }],
    ['GET', '/api/spaces/default/ai/grants'],
    ['DELETE', '/api/spaces/default/ai/grants/grant1'],
    ['DELETE', '/api/spaces/default/ai/grants?all=true'],
    // notifications and preferences
    ['GET', '/api/notifications'],
    ['POST', '/api/notifications/read', { ids: ['x'] }],
    ['POST', '/api/notifications/read-all', {}],
    ['PATCH', '/api/prefs', { set: { a: 1 } }],
    // the drop area: the person's own items (the seed has five; a file's bytes and the live stream are not JSON, so
    // they are called and not compared)
    ['GET', '/api/drop'],
    ['POST', '/api/drop', { kind: 'text', text: 'probe' }],
    ['POST', '/api/drop', { kind: 'link', url: 'https://example.org/probe', title: 'Probe' }],
    ['POST', '/api/drop/files?name=probe.png'],
    ['PUT', '/api/drop/expiry', { days: 30 }],
    ['PATCH', '/api/drop/01FDROP002', { pinned: true }],
    ['GET', '/api/drop/01FDROP004/file'],
    ['GET', '/api/drop/01FDROP004/file?inline=1'],
    ['GET', '/api/drop/events'],
    ['POST', '/api/drop/01FDROP003/inbox', {}],
    ['DELETE', '/api/drop/01FDROP005'],
    // the person's to-dos (the seed has eight), and the one on a page
    ['GET', '/api/todos'],
    ['GET', '/api/todos?state=done'],
    ['GET', '/api/todos/due?before=2099-01-01T00:00:00Z'],
    ['POST', '/api/todos', { title: 'probe' }],
    ['POST', '/api/todos/email', { email: false }],
    ['PATCH', '/api/todos/01FTODO003', { done: true }],
    ['DELETE', '/api/todos/01FTODO004'],
    ['GET', '/api/account/notifications'],
    ['PATCH', '/api/account/notifications', { groups: { results: true } }],
    ['GET', '/api/notifications/push'],
    ['GET', '/api/admin/push'],
    ['PUT', '/api/admin/push', { fcm: null }],
    ['POST', '/api/admin/push/test'],
    ['GET', `/api/spaces/default/pages/${fx.data.spaces[0].pages[0].id}/todo`],
    ['PUT', `/api/spaces/default/pages/${fx.data.spaces[0].pages[0].id}/todo`, { email: false }],
    ['DELETE', `/api/spaces/default/pages/${fx.data.spaces[0].pages[0].id}/todo`],
    // the people of a space, and the groups in it
    ['GET', '/api/spaces/default/members'],
    ['POST', '/api/spaces/default/members', { username: 'olive', role: 'viewer' }],
    [
      'POST',
      '/api/spaces/default/members/batch',
      { rows: [{ user: 'pam' }, { user: 'pam' }, { user: 'admin' }, { user: 'nobody' }, { user: '' }], dryRun: true },
    ],
    [
      'POST',
      '/api/spaces/default/invited/01FAI1/resend',
      () =>
        void fx.data.area.addressInvites.push({
          id: '01FAI1',
          space: 'default',
          email: 'sam@example.org',
          role: 'viewer',
          by: fx.data.auth.users[0].id,
          at: '2026-12-01T00:00:00Z',
          expires: Date.now() + 86_400_000,
          sent: 1,
          last: 0,
        }),
    ],
    ['DELETE', '/api/spaces/default/invited/01FAI1'],
    ['POST', '/api/mail/stop', { token: 't', stop: true }],
    ['GET', '/api/spaces/default/members/effective'],
    ['PATCH', `/api/spaces/default/members/${olive.id}`, { role: 'editor' }],
    ['DELETE', `/api/spaces/default/members/${olive.id}`],
    ['POST', '/api/spaces/default/groups', { groupId: group.id, role: 'viewer' }],
    ['PATCH', `/api/spaces/default/groups/${group.id}`, { role: 'editor' }],
    ['DELETE', `/api/spaces/default/groups/${group.id}`],
    ['GET', '/api/spaces/default/people?q=ol'],
    ['GET', '/api/people?q=ol'],
    ['GET', '/api/groups?q=eng'],
    // the day's text
    ['GET', '/api/spaces/default/daily/settings'],
    ['PUT', '/api/spaces/default/daily/settings', { daily: { folder: '工作' } }],
    ['GET', '/api/spaces/default/daily/prefs'],
    ['PUT', '/api/spaces/default/daily/prefs', { inherit: true, apis: [] }],
    // what the editor and the settings read
    ['GET', `${other.id ? `/api/spaces/default/pages/${other.id}` : P}/links`],
    ['GET', `${other.id ? `/api/spaces/default/pages/${other.id}` : P}/headings`],
    ['GET', `/api/spaces/default/pages/${other.id}/backlinks`],
    ['GET', `/api/spaces/default/pages/${other.id}/history`],
    ['GET', `/api/spaces/default/pages/NOPE/versions/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`],
    ['POST', '/api/spaces/default/types/task/rename-field', { baseRev: 'x', from: 'status', to: 'state' }],
    ['GET', '/api/spaces/default/templates/diary'],
    // the remote repository
    ['PUT', '/api/spaces/default/remote', { url: 'https://example.test/n.git', credential: { type: 'token' } }],
    ['GET', '/api/spaces/default/remote'],
    ['POST', '/api/spaces/default/remote/key', {}],
    ['POST', '/api/spaces/default/remote/sync', {}],
    ['POST', '/api/spaces/default/remote/accept', { commit: 'c' }],
    ['PUT', '/api/spaces/default/remote/assets', { url: 'https://example.test/a.git', credential: { type: 'token' } }],
    ['GET', '/api/spaces/default/remote/assets'],
    ['POST', '/api/spaces/default/remote/assets/move', {}],
    ['POST', '/api/spaces/default/remote/assets/move-back', {}],
    ['DELETE', '/api/spaces/default/remote/assets'],
    ['DELETE', '/api/spaces/default/remote'],
    // Last: it gives the space a GitHub Pages target, which no probe after it should see.
    [
      'POST',
      '/api/spaces/default/publishing/github-pages/publish',
      () => {
        fx.data.spaces[0].publishing.section.githubPages = {
          repository: 'probe/site',
          branch: 'gh-pages',
          via: 'app',
          domain: null,
        }
        return undefined
      },
    ],
    // After the last: deleting one's own account signs the session out. Another site administrator first, so that the
    // one signed in is not the last.
    [
      'POST',
      '/api/account/deletion',
      () => {
        const a = fx.data.auth
        a.users.push({ ...DEMO_MEMBER, id: '01FXDELPRB', username: 'second-admin', siteAdmin: true })
        const me = a.users.find((u) => u.id === a.signedIn)!
        return { mode: 'scheduled', confirm: me.username }
      },
    ],
  ]
}

// These are nothing without what an earlier answer gave, sent as a header: appSignIn.test.ts asks them in their order.
const IN_ORDER = [
  'POST /api/app/signin/finish',
  'POST /api/app/session',
  // Answered without a body, and with a condition: push.test.ts.
  'PUT /api/app/push',
  'DELETE /api/app/push',
  'PUT /api/notifications/push',
  'DELETE /api/notifications/push',
]

// What the real server's answer is for a call that the contract suite cannot make (it needs a provider, a mail
// server or an authorization client): nothing is recorded, so nothing is compared. Each says why.
const UNRECORDED: Record<string, string> = {
  'DELETE /api/account/sessions 200': 'the contract suite ends one sign-in at a time',
  'GET /api/captcha 200': 'the server answers it only when a captcha is on',
  'POST /api/spaces/default/publishing/github-pages/publish 202': 'needs a GitHub that answers',
  'POST /api/session/handoff 200': 'needs another host of the server: the contract suite has only one',
  'POST /api/auth/oidc/company/start 200': 'needs a provider',
  'POST /api/auth/oidc/{}/start 200': 'needs a provider',
  'POST /api/account/links/company/start 200': 'needs a provider',
  'POST /api/account/links/{}/start 200': 'needs a provider',
  'POST /api/auth/passkey/begin 200': 'needs a passkey',
  'POST /api/auth/passkey/finish 200': 'needs a passkey',
  'POST /api/account/passkeys/begin 200': 'needs a passkey',
  'POST /api/session/verify/passkey/begin 200': 'needs a passkey',
  'POST /api/session/reverify/passkey/begin 200': 'needs a passkey',
  'POST /api/session/reverify/passkey/finish 200': 'needs a passkey',
  'POST /api/session/reverify/email/begin 202': 'needs mail',
  'POST /api/session/reverify/email/finish 200': 'needs mail',
  'POST /api/session/reverify/signin/start 200': 'needs a linked provider',
  'POST /api/session/emergency/begin 200': 'needs a passkey',
  'POST /api/account/passkeys/finish 200': 'needs a passkey',
  'POST /api/spaces/default/invited/{}/resend 200': 'needs mail',
  'POST /api/register 202': 'needs mail',
  'POST /api/register/confirm 200': 'needs mail',
  'POST /api/register/request 200': 'needs mail and a domain verified by DNS',
  'POST /api/register/request/withdraw 200': 'needs mail and a domain verified by DNS',
  'POST /api/password/forgot 202': 'needs mail',
  'POST /api/auth/email/begin 202': 'needs mail',
  'POST /api/invites/code/begin 202': 'needs mail',
  'POST /api/invites/code/finish 200': 'needs mail',
  'POST /api/auth/email/finish 200': 'needs mail',
  'POST /api/auth/email/signup 201': 'needs mail',
  'POST /api/password/reset/check 200': 'needs mail',
  'GET /api/oauth/consent 200': 'needs an authorization client',
  'POST /api/oauth/consent 200': 'needs an authorization client',
  'POST /api/setup 200': 'needs a server with no account',
  'POST /api/app/signin 200': 'needs a server with a public address',
  'POST /api/account/deletion 200':
    'signs its account out everywhere and deletes it a week later: the suite keeps its accounts',
  ...ADMIN_UNRECORDED,
  'GET /api/admin/push 200': 'the contract suite keeps no keys of the push services',
  'PUT /api/admin/push 200': 'the contract suite keeps no keys of the push services',
  'POST /api/admin/push/test 200': 'the contract suite keeps no keys of the push services',
  'PATCH /api/account/passkeys/{} 200': 'needs a passkey',
  'POST /api/account/emails 202': 'needs mail',
  'POST /api/account/emails/verify 200': 'needs mail',
  'POST /api/account/email/verify 200': 'needs mail',
  'GET /api/account/grants 200': 'needs an authorization server',
  'PATCH /api/account/grants/{} 200': 'needs an authorization server',
  'DELETE /api/account/grants 200': 'needs an authorization server',
  // Who limits AI apps and tokens (docs/api.md, "AI apps and tokens"): the Go API tests cover these.
  'GET /api/spaces/default/ai 200': "not recorded until the server's own contract run has it",
  'PUT /api/spaces/default/ai/access 200': "not recorded until the server's own contract run has it",
  'GET /api/spaces/default/ai/grants 200': "not recorded until the server's own contract run has it",
  'DELETE /api/spaces/default/ai/grants/{} 200': "not recorded until the server's own contract run has it",
  'DELETE /api/spaces/default/ai/grants 200': "not recorded until the server's own contract run has it",
  'POST /api/spaces/default/members 200': 'the contract suite adds people through the batch',
  'POST /api/spaces/default/groups 200':
    'needs a group, which the contract suite makes only through the administration',
  'POST /api/spaces/default/types/task/rename-field 200': 'the contract suite does not rename a field yet',
  'PUT /api/spaces/default/remote 200': 'needs a remote repository',
  'GET /api/spaces/default/remote 200': 'needs a remote repository',
  'POST /api/spaces/default/remote/sync 200': 'needs a remote repository',
  'POST /api/spaces/default/remote/accept 200': 'needs a remote repository',
  'PUT /api/spaces/default/remote/assets 200': 'needs a remote repository',
  'GET /api/spaces/default/remote/assets 200': 'needs a remote repository',
  'POST /api/spaces/default/remote/assets/move 200': 'needs a remote repository',
  'POST /api/spaces/default/remote/assets/move-back 200': 'needs a remote repository',
  'POST /api/account/links/github/start 200': 'needs a platform',
  'GET /api/account/links/github/owners 200': 'needs a platform',
  'GET /api/account/links/github/repos 200': 'needs a platform',
  'GET /api/admin/providers 200': 'needs a platform',
  'GET /api/admin/providers/github 200': 'needs a platform',
  'PUT /api/admin/providers/github 200': 'needs a platform',
  'POST /api/admin/providers/github/check 200': 'needs a platform',
  'POST /api/admin/providers/github/manifest 200': 'needs a platform',
  'POST /api/admin/providers/github/manifest/retry 200': 'needs a platform',
  'POST /api/account/github/install 200': 'needs a platform',
  'GET /api/account/github/installations/{}/spaces 200': 'needs a platform',
  'GET /api/account/github/installations/{}/repos 200': 'needs a platform',
  'DELETE /api/account/github/installations/{} 200': 'needs a platform',
  'GET /api/admin/github/installations 200':
    'needs an organization, which the contract suite administers only through the site',
  'POST /api/admin/github/install 200': 'needs a platform',
  'GET /api/admin/github/installations/{}/spaces 200': 'needs a platform',
  'GET /api/admin/github/installations/{}/repos 200': 'needs a platform',
  'DELETE /api/admin/github/installations/{} 200': 'needs a platform',
  'POST /api/admin/providers 201': 'needs a platform',
  'GET /api/admin/providers/gl 200': 'needs a platform',
  'PATCH /api/admin/providers/gl 200': 'needs a platform',
  'POST /api/admin/providers/gl/check 200': 'needs a platform',
}

// A probe is meant to succeed. One that answers 404 is a route that is missing or a probe that is wrong, unless it
// is here with the reason the 404 is right.
const NOT_FOUND: Record<string, string> = {
  'GET /api/spaces/default/pages/NOPE/versions/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa': 'a page that does not exist',
  'DELETE /api/spaces/default/pages/NOPE': 'a page that does not exist',
  'DELETE /api/spaces/default': 'only the engine of several spaces (serve --data) has it; the server answers 404',
}

describe('the fixtures against the recorded shapes', () => {
  const fx = createFixtureServer({
    mode: 'accounts',
    signedIn: true,
    data: (d) => {
      d.auth.invite = { token: 'inv', role: 'member' }
      // Adding an address takes a server that sends mail.
      d.auth.forgot = true
      // Only a verified address can be made the primary one.
      d.area.account.emails.push({
        email: 'third@example.test',
        primary: false,
        verified: true,
        created: '2026-01-01T00:00:00Z',
      })
      d.auth.consents.r1 = {
        client: { name: 'c', id: 'https://c.example/', host: 'c.example' },
        redirectHost: 'c.example',
        punycode: false,
        scopes: ['read'],
        spaces: [],
        user: { id: 'u', name: 'n' },
      }
      d.spaces[0].types.push({ name: 'memo', title: '备忘', rev: 'r', fields: [] })
      githubProvider(d, 'connected')
      githubInstallations(d)
      // The server lists a plain address first, as a provider that holds nothing: that is the recorded shape of an entry.
      d.area.connections.providers.unshift({
        id: 'git',
        type: 'git',
        host: '',
        name: 'Git',
        owner: 'site',
        capabilities: {
          createRepo: false,
          installations: false,
          connectAccount: false,
          storageTarget: false,
          partialSync: 'unknown',
        },
        configured: true,
        app: null,
        userAuthorization: false,
        connection: null,
        leftovers: [],
      })
      leaveRepository(d, 'tang-gh/poems')
      addPerson(d, 'olive')
      addPerson(d, 'pam')
      d.area.daily.site.default = { kind: 'list' }
      addGroup(d, 'Engineering')
      d.spaces[0].checks.push({
        kind: 'unreferenced_attachment',
        path: 'assets/a/old.png',
        message: 'No page refers to this file.',
        rev: '',
        detail: { path: 'assets/a/old.png', bytes: 2048, since: '2026-01-01T00:00:00Z' },
        fix: null,
      })
      d.spaces[0].templates.push({ name: 'diary', path: '.petalbook/templates/diary.md', rev: 'r', meta: {}, body: '' })
      d.area.account.passkeys.push({ id: 'pk1', name: 'Key', created: '2026-01-01T00:00:00Z', synced: false })
      d.area.account.links.push({
        id: 'id1',
        providerId: 'company',
        provider: 'Company',
        slug: 'company',
        kind: 'oidc',
        label: 'a@b.c',
        signin: true,
        created: '2026-01-01T00:00:00Z',
      })
      addToken(d, 'one')
      withAuthorizationServer(d)
      approveApp(d, 'App')
      addNotification(d, 'invite', 'default', { space: 'S', role: 'editor', by: 'B' })
      // Further GitHub providers: the site's, and an organization's own while the site allows it.
      githubProviderMore(d, 'corp')
      githubProviderMore(d, 'acme-ghes', {}, true)
      d.area.connections.ownGithub = true
      seedDrop(d.drop, d.auth.users[0].id, Date.now())
      seedTodos(d.todos, d.auth.users[0].id, d.spaces[0].info, Date.now())
      d.myExports.push({
        owner: d.auth.users[0].id,
        id: '01EXPROBE',
        state: 'ready',
        kind: 'space',
        space: { id: 'default', name: 'Notes', open: true },
        folder: '',
        format: 'md',
        bytes: 18423,
        created: '2026-12-01T08:00:00Z',
        finished: '2026-12-01T08:01:00Z',
        expires: '2026-12-08T08:00:00Z',
        error: '',
        warnings: [],
        missing: 0,
      })
    },
  })
  const calls = probes(fx)

  it('every answer has the shape the server was recorded to give', () => {
    const problems: string[] = []
    for (const [method, path, body] of calls) {
      const made = typeof body === 'function' ? (body as () => unknown)() : body
      const zip = path.includes('/import?') ? makeZip({ 'Probe.md': 'probe' }) : undefined
      const r = fx.handle(method, path, made === undefined ? undefined : JSON.stringify(made), null, zip)
      if (r.status === 404 && `${method} ${path}` in NOT_FOUND) continue
      if (r.status >= 400) {
        problems.push(`${method} ${path}: refused with ${r.status}`)
        continue
      }
      if (r.body === undefined) continue
      const key = `${method} ${routeOf(path)} ${r.status}`
      const shape = shapeFor(method, path, r.status)
      if (shape === undefined) {
        if (!(key in UNRECORDED)) problems.push(`${key}: no recorded shape`)
        continue
      }
      if (key in UNRECORDED) problems.push(`${key}: is recorded now; take it off the unrecorded list`)
      const answer = JSON.parse(JSON.stringify(r.body))
      // The contract server has no platform set up: of a provider's App and connection only the null is recorded.
      if (key === 'GET /api/account/links 200')
        for (const p of answer.providers) Object.assign(p, { app: null, connection: null })
      // The contract server's account has a password and nothing else: of the list of sign-in methods only the
      // password row is recorded (the other kinds are checked against the server in the Go tests).
      if (key === 'GET /api/account 200')
        answer.methods = answer.methods.filter((x: { type: string }) => x.type === 'password')
      const [s, v] = pruned(shape, answer)
      for (const m of misfits(v, s)) if (!isAhead(`${key}: ${m}`)) problems.push(`${key}: ${m}`)
    }
    expect(problems).toEqual([])
  })

  it('lets through only the language keys of the routes that carry them', () => {
    expect(isAhead('GET /api/session 200: $.user.lang: a new key')).toBe(false)
    expect(isAhead('GET /api/admin/daily 200: $.providers[3].options[0].values[2].label.zh: missing')).toBe(true)
    // Any other language key, on any other route or place, is a drift.
    expect(isAhead('GET /api/spaces 200: $.spaces[0].lang: a new key')).toBe(false)
    expect(isAhead('GET /api/users 200: $.users[0].lang: a new key')).toBe(false)
    expect(isAhead('GET /api/session 200: $.user.lang: string, recorded number')).toBe(false)
    expect(isAhead('GET /api/session 200: $.methods.lang: a new key')).toBe(false)
    expect(isAhead('GET /api/spaces/default/daily 200: $.quote.label.en: missing')).toBe(false)
    expect(isAhead('GET /api/admin/daily 200: $.apis[0].label.en: missing')).toBe(false)
    expect(isAhead('GET /api/admin/daily 200: $.providers[0].label.zh-CN: a new key')).toBe(false)
  })

  it('has a probe for every route', () => {
    // The routes of /api; /mcp and the discovery documents beside it are not recorded by the contract suite.
    const unprobed = fx.routes
      .filter(([, pattern]) => pattern.startsWith('/api/'))
      .filter(([m, pattern]) => !calls.some(([cm, path]) => cm === m && match(pattern, path.split('?')[0])))
      .map(([m, pattern]) => `${m} ${pattern}`)
      .filter((route) => !IN_ORDER.includes(route))
    expect(unprobed).toEqual([])
  })
})
