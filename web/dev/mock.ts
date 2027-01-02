// Dev-only API for UI work, served by Vite on the fixtures (src/api/fixtures). Enabled by `npm run dev:mock`
// (vite --mode mock); never imported by a production build. Pages render, lists page, and forms save and read back;
// the server's behavior (refusals, drafts that commit themselves, quotas) is the real server's, reached with
// `npm run dev` against `serve`. Data lives in memory and is reset on restart. MOCK_DELAY_MS adds latency to every call.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { downloadsShell } from './downloadsShell.ts'
import { phoneShell } from './phoneShell.ts'
import { createLocalPlace } from '../src/api/fixtures/localPlace.ts'
import { CLOUD_SCENES, cloudStorage, type CloudScene } from '../src/api/fixtures/cloudStorage.ts'
import { mockDeviceEngine } from '../src/api/fixtures/deviceStorage.ts'
import { announcement, seedCrowd, sentAnnouncement } from '../src/api/fixtures/data/announcements.ts'
import { seedAdminDemo } from '../src/api/fixtures/data/adminDemo.ts'
import { seedThirdParty } from '../src/api/fixtures/data/thirdPartyScene.ts'
import { seedDrop } from '../src/api/fixtures/data/drop.ts'
import { seedSiteLinks } from '../src/api/fixtures/siteLinks.ts'
import { sceneOfOwnSpaces } from '../src/api/fixtures/data/ownMoves.ts'
import { CONNECT_SCENES, sceneOfConnect } from '../src/api/fixtures/data/connect.ts'
import { MOVE_SCENES, sceneOfMove } from '../src/api/fixtures/data/moves.ts'
import { seedTodos } from '../src/api/fixtures/data/todos.ts'
import { seedWork } from '../src/api/fixtures/data/systemWork.ts'
import { seedTraffic } from '../src/api/fixtures/data/traffic.ts'
import { seedUsage, seedUsageVersions } from '../src/api/fixtures/data/usage.ts'
import { seedOrgFeedback } from '../src/api/fixtures/data/feedback.ts'
import { seedOrgReports, seedSiteReports } from '../src/api/fixtures/data/reports.ts'
import { homeClean } from '../src/api/fixtures/data/home.ts'
import { isBand } from '../src/api/fixtures/data/pressure.ts'
import { addNotification, addProblems, approveApp, withAuthorizationServer } from '../src/api/fixtures/data/area.ts'
import { giveLogo, givePicture, giveSpaceIcon } from '../src/api/fixtures/data/avatars.ts'
import {
  githubInstallations,
  githubPendingClaims,
  githubProvider,
  githubProviderMore,
} from '../src/api/fixtures/data/connections.ts'
import {
  emptySpace,
  sharedSpace,
  type FixtureData,
  type FixtureOptions,
  type PageSharingRec,
  type SpaceData,
} from '../src/api/fixtures/data/model.ts'
import type { IconColor } from '../src/api/types.ts'
import { INVITE_TOKEN, MEMBER_PERMISSIONS, MOCK_ADMIN, SETUP_TOKEN } from '../src/api/fixtures/data/people.ts'
import { seedSharedPage } from '../src/api/fixtures/data/history.ts'
import { openWithSite } from '../src/api/fixtures/data/pageSharing.ts'
import type { SharingAccess } from '../src/api/fixtures/data/sharing.ts'
import { seedSchedule } from '../src/api/fixtures/data/schedule.ts'
import {
  addFolders,
  addGroup,
  addPerson,
  addSpaces,
  blockPeople,
  inviteMe,
  inviteTo,
} from '../src/api/fixtures/data/scenes.ts'
import { revOf } from '../src/api/fixtures/routes/files.ts'
import { newHost } from '../src/api/fixtures/routes/hosts.ts'
import { exportLimits } from '../src/api/fixtures/routes/exports.ts'
import { reverifyData } from '../src/api/fixtures/routes/reverify.ts'
import { createFixtureServer } from '../src/api/fixtures/server.ts'
import type { ApprovalExport, OwnLevel, ReverifyMethod, StorageDue } from '../src/api/types.ts'

// The body as bytes: an uploaded file must reach the server unchanged. JSON requests read the same bytes as text.
// It rejects after 30 seconds without a byte, or 2 minutes in all, as the server gives up on one.
function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    const late = () => reject(new Error('the body did not arrive in time'))
    const all = setTimeout(late, 120_000)
    let idle = setTimeout(late, 30_000)
    const done = () => {
      clearTimeout(all)
      clearTimeout(idle)
    }
    req.on('data', (c: Buffer) => {
      chunks.push(c)
      clearTimeout(idle)
      idle = setTimeout(late, 30_000)
    })
    req.on('end', () => {
      done()
      resolve(Buffer.concat(chunks))
    })
    req.on('error', (e) => {
      done()
      reject(e)
    })
  })
}

// MOCK_PAGE_SHARING (see above). The keys are written here, so that the log can print each address.
const PAGE_LINKS = {
  anyone: { id: '01FLDEMOANYONE', key: 'demoAnyoneKey000000000' },
  account: { id: '01FLDEMOSIGNIN', key: 'demoSignInKey000000000' },
  dead: { id: '01FLDEMOENDED0', key: 'demoEndedKey0000000000' },
}
function seedPageSharing(d: FixtureData) {
  const now = Date.now()
  const hour = 3_600_000
  const me = d.auth.users[0]!.id
  const id = (n: number) => `01FPSHARE${String(n).padStart(4, '0')}`
  const page = (s: SpaceData, n: number, title: string, body: string, ago: number, cover = '') => {
    s.pages.push({
      id: id(n),
      folder: '',
      file: `${title}.md`,
      meta: { id: id(n), title, created: '2026-11-20', ...(cover ? { cover } : {}) },
      body,
      updated: now - ago * hour,
    })
    return id(n)
  }
  const share = (s: SpaceData, p: string, who: 'signedIn' | 'anyone', link: { id: string; key: string }, ends = 0) => {
    s.pageSharing ??= {}
    const rec: PageSharingRec = { who, link: { ...link, ends: ends ? now + ends * hour : null }, openers: [] }
    s.pageSharing[p] = rec
    return rec
  }
  const names = ['王小明', 'Sam Ortiz', '陈嘉', 'Margaret Alexandra O’Connor-Whitfield', '李雯', 'Priya Natarajan']
  const people = Array.from({ length: 100 }, (_, i) =>
    addPerson(d, `reader${i}`, { name: names[i] ?? `${names[i % names.length]} ${i + 1}` }),
  )

  // The administrator's own pages: one anyone opens with its link, a hundred people behind it, one of them blocked.
  const own = d.spaces[0]!
  const plan = page(own, 1, '发布计划', '## 目标\n\n在一月前发布。\n\n- 写好说明\n- 通知大家\n', 5)
  share(own, plan, 'anyone', { id: '01FLDEMOOWN000', key: 'demoOwnKey000000000000' }, 24 * 30).openers.push(
    ...people.map((u, i) => ({ user: u.id, at: now - i * 2 * hour, link: '01FLDEMOOWN000', blocked: i === 3 })),
  )
  const ended = page(own, 2, '周末徒步', '带上水和雨衣。\n', 30)
  share(own, ended, 'signedIn', { id: '01FLDEMOOWN001', key: 'demoOwnKey100000000000' }, -48)

  // Somebody else's space, none of which the administrator is a member of.
  const other = emptySpace({ id: '01FDEMOOTHER', name: '别人的空间', role: '', directRole: '', permissions: [] })
  d.spaces.push(other)
  const agenda = page(other, 3, '报名须知', '每个人带一份午餐。\n\n集合地点在北门。\n', 2)
  share(other, agenda, 'anyone', { id: '01FLDEMOAGENDA', key: 'demoAgendaKey000000000' })
  const trip = page(
    other,
    4,
    '秋季出游安排',
    [
      '十月的最后一个周六出发，全程一天。下面是路线和要带的东西。',
      '## 路线',
      '早上八点在北门集合，先去水库，下午沿山路返回。',
      `报名前请看 [报名须知](${id(3)}.md)，费用见 [预算表](../财务/01FPSHARE9999.md)。`,
      '## 要带的东西',
      '- 雨衣\n- 水\n- 轻便的鞋',
      '路线图见 [这里](https://example.com/map)。[跳到路线](#路线)',
      '![集合地点](assets/north-gate.png)',
    ].join('\n\n'),
    3,
    '/assets/hill.jpg',
  )
  share(other, trip, 'anyone', PAGE_LINKS.anyone)
  const notes = page(other, 5, '团队须知', '有账号的人凭链接可以查看。\n', 8)
  share(other, notes, 'signedIn', PAGE_LINKS.account).access = 'edit'
  const old = page(other, 6, '旧的通知', '已经过期。\n', 90)
  share(other, old, 'anyone', PAGE_LINKS.dead, -24)

  // "Shared with me": the pages the administrator opened, a hundred of them, some with long titles.
  const opened = (p: string, link: string, ago: number) =>
    other.pageSharing![p]!.openers.push({ user: me, at: now - ago * hour, link, blocked: false })
  opened(trip, PAGE_LINKS.anyone.id, 1)
  opened(agenda, '01FLDEMOAGENDA', 2)
  for (let i = 0; i < 100; i++) {
    const title =
      i % 9 === 4
        ? `二〇二七年度跨部门协作流程与各阶段负责人名单（第 ${i + 1} 版，含附件说明与历史记录）`
        : `会议纪要 ${i + 1}`
    const p = page(other, 100 + i, title, '纪要正文。\n', 100 + i)
    const link = `01FLDEMOM${String(i).padStart(5, '0')}`
    share(other, p, 'anyone', { id: link, key: `k${link}` })
    opened(p, link, 3 + i * 7)
  }

  // By name: a page with a few people and two invitations, one with a hundred, one of somebody else's that the
  // administrator edits, and an invitation to an address of theirs.
  const by = people[0]!.id
  const mail = (i: number) => Object.assign(people[i]!, { email: `reader${i}@example.org`, emailVerified: true })
  people.forEach((_, i) => i % 3 !== 2 && mail(i))
  const waits = (n: number, email: string, access: 'read' | 'edit', days: number) => ({
    id: `01FVDEMO${String(n).padStart(4, '0')}`,
    email,
    access,
    at: now - hour,
    sent: 1,
    expires: now + days * 24 * hour,
    by,
  })
  const named = (count: number) =>
    people.slice(0, count).map((u, i) => ({
      user: u.id,
      access: i % 2 ? ('read' as const) : ('edit' as const),
      at: now - i * hour,
      by: me,
    }))
  own.pageSharing![plan]!.people = named(3)
  own.pageSharing![plan]!.invited = [
    waits(1, 'margaret.oconnor-whitfield@engineering.example.org', 'edit', 29),
    waits(2, 'sam@example.org', 'read', -1),
  ]
  const crowd = page(own, 7, '全员通知', '请大家阅读。\n', 12)
  own.pageSharing![crowd] = { who: 'members', link: null, openers: [], people: named(100) }
  const draft = page(
    other,
    8,
    '春季活动方案',
    [
      '请在下面直接修改，改动会自动保存。',
      '## 时间',
      '四月的第二个周六，上午九点开始。',
      '## 分工',
      `场地由小组负责，名单见 [联系表](${id(6)}.md)。`,
      '- 场地布置\n- 物资采购\n- 现场引导',
      '| 项目 | 负责人 |\n| --- | --- |\n| 场地 | 陈嘉 |\n| 物资 | 李雯 |',
    ].join('\n\n'),
    1,
  )
  other.pageSharing![draft] = {
    who: 'members',
    link: null,
    openers: [],
    people: [{ user: me, access: 'edit', at: now, by }],
  }
  Object.assign(d.auth.users[0]!, { email: d.auth.users[0]!.email || 'admin@example.org', emailVerified: true })
  const asked = page(other, 9, '预算草案', '草案正文。\n', 1)
  other.pageSharing![asked] = {
    who: 'members',
    link: null,
    openers: [],
    invited: [waits(3, d.auth.users[0]!.email!, 'edit', 30)],
  }
}

// MOCK_SPACE_LINK (see above). The keys are written here, so that the log can print each address.
const SPACE_LINKS = {
  own: { id: '01FLSPACEOWN00', key: 'demoSpaceOwnKey0000000' },
  read: { id: '01FLSPACEREAD0', key: 'demoSpaceReadKey000000' },
  edit: { id: '01FLSPACEEDIT0', key: 'demoSpaceEditKey000000' },
}
const OUTSIDE_TENANT = '01TNOUTSIDE'
function seedSpaceLink(d: FixtureData, tenant: string, own: SpaceData, how: string) {
  if (!['1', 'closed', 'organization', 'limited'].includes(how))
    throw new Error('MOCK_SPACE_LINK must be 1, closed, organization or limited')
  const now = Date.now()
  const hour = 3_600_000
  const me = d.auth.users[0]!.id
  const names = ['王小明', 'Sam Ortiz', '陈嘉', 'Margaret Alexandra O’Connor-Whitfield', '李雯', 'Priya Natarajan']
  const people = names.map((name, i) => addPerson(d, `visitor${i}`, { name }))
  const open = (s: SpaceData, access: SharingAccess, link: { id: string; key: string }, who: string[]) => {
    s.access = access
    s.sharing = {
      link: { ...link, ends: null },
      openers: who.map((user, i) => ({ user, at: now - (i + 1) * 3 * hour, link: link.id, blocked: false })),
    }
  }
  // The administrator's own space of the organization, which they manage.
  open(
    own,
    how === 'closed' ? 'none' : how === 'organization' ? 'read' : 'linkRead',
    SPACE_LINKS.own,
    people.map((u) => u.id),
  )
  if (how !== '1' && how !== 'limited') own.sharing = undefined
  if (how === 'limited')
    (d.admin.tenantRules[tenant] ??= {})['sharing.maxOpen'] = {
      value: 'organization',
      lower: { mode: 'tighten' },
      inEffect: true,
      siteLocked: false,
    }
  // Spaces of an organization the administrator is not in, which they opened by their links: one to read, one to edit.
  d.admin.tenants.push({ ...d.admin.tenants[0]!, id: OUTSIDE_TENANT, slug: 'harbor', name: 'Harbor', default: false })
  const other = (id: string, name: string, access: SharingAccess, link: { id: string; key: string }, emoji: string) => {
    const s = emptySpace({ id, name, role: '', directRole: '', permissions: [] })
    s.tenant = OUTSIDE_TENANT
    d.spaces.push(s)
    giveSpaceIcon(d, id, { emoji })
    open(s, access, link, [me])
    ;['项目计划', '会议纪要', '交付清单'].forEach((title, i) => {
      const page = `${id}P${i}`
      s.pages.push({
        id: page,
        folder: i === 2 ? '交付' : '',
        file: `${title}.md`,
        meta: { id: page, title, created: '2026-11-20', tags: ['项目'] },
        body: `## ${title}\n\n这一页随整个空间分享。先看目录，再按需要查阅各节。\n\n- 目标\n- 做法\n- 负责人\n`,
        updated: now - (i + 1) * 5 * hour,
      })
    })
  }
  other('01FDEMOLINKR', '海港改造项目', 'linkRead', SPACE_LINKS.read, '⚓')
  other('01FDEMOLINKE', '联合发布筹备', 'linkEdit', SPACE_LINKS.edit, '🚀')
  // More pages than one change through a link may cover, and in each space a page that is gone with unsaved text in it.
  const edited = d.spaces.find((s) => s.info.id === '01FDEMOLINKE')!
  for (let i = 1; i <= 13; i++) {
    const id = `01FDEMOLINKEL${i}`
    edited.pages.push({
      id,
      folder: '清单',
      file: `清单-${i}.md`,
      meta: { id, title: `发布清单 ${i}`, created: '2026-11-20' },
      body: '',
      updated: now - (i + 4) * hour,
    })
  }
  // A page edited by its own link and then deleted, with links into the space and a picture in the unsaved text.
  edited.orphans = {
    '01FDEMOSHAREDGONE': {
      version: 'v-shared',
      baseRev: 'gone',
      meta: {},
      body: '周四上午核对[交付清单](hidden:a1)，下午确认负责人。\n\n![场地平面图](/assets/plan.png)\n\n- 场地和设备\n- 参加的人\n',
      updated: now - 2 * hour,
      first: now - 3 * hour,
    },
  }
  for (const id of ['01FDEMOLINKR', '01FDEMOLINKE']) {
    const s = d.spaces.find((x) => x.info.id === id)!
    s.orphans = {
      ...s.orphans,
      [`${id}GONE`]: {
        version: 'v-gone',
        baseRev: 'gone',
        meta: { id: `${id}GONE`, title: '验收安排', tags: ['项目'] },
        body: '## 验收安排\n\n周四上午在现场核对交付清单，下午整理问题并确认负责人。\n\n- 场地和设备\n- 参加的人\n',
        updated: now - 2 * hour,
        first: now - 3 * hour,
      },
    }
  }
}

// MOCK_SHARING (see above).
function seedSharing(d: FixtureData, tenant: string, own: SpaceData, how: string) {
  if (!['1', 'limited', 'forced', 'many'].includes(how))
    throw new Error('MOCK_SHARING must be 1, limited, forced or many')
  const now = Date.now()
  const pages = (s: SpaceData, titles: string[]) =>
    titles.forEach((title, i) => {
      const id = `${s.info.id}P${i}`
      s.pages.push({
        id,
        folder: '',
        file: `${title}.md`,
        meta: { id, title, created: '2026-11-20' },
        body: `## ${title}\n\n这一页对组织内的所有人开放。先看目录，再按需要查阅各节。\n\n- 目标\n- 做法\n- 负责人\n`,
        updated: now - (i + 1) * 5 * 3_600_000,
      })
    })
  const opened = (name: string, access: SharingAccess, emoji: string, titles: string[]) => {
    const s = emptySpace({
      id: `01FOPEN${String(d.spaces.length).padStart(3, '0')}`,
      name,
      role: '',
      directRole: '',
      permissions: [],
    })
    s.tenant = tenant
    s.access = access
    d.spaces.push(s)
    giveSpaceIcon(d, s.info.id, { emoji })
    pages(s, titles)
    return s
  }
  own.access = 'read'
  // Its other people: two with an account of their own, and a group.
  const li = addPerson(d, 'liwen', { name: '李雯' })
  const chen = addPerson(d, 'chenjia', { name: '陈嘉' })
  d.area.members[own.info.id] = [
    { userId: d.auth.users[0].id, role: 'owner' },
    { userId: li.id, role: 'editor' },
    { userId: chen.id, role: 'viewer' },
  ]
  const team = addGroup(d, '设计组', [li.id, chen.id])
  d.area.spaceGroups[own.info.id] = [{ groupId: team.id, role: 'viewer' }]
  pages(own, ['欢迎来到 Acme', '请假与报销', '办公室指南'])
  opened('员工手册', 'read', '📘', ['入职第一周', '假期政策', '设备申领'])
  opened('产品路线图', 'edit', '🗺️', ['下一季度目标', '版本计划']).info.added = true
  opened('设计系统', 'read', '🎨', ['颜色与字体', '组件清单'])
  opened('市场资料', 'edit', '📣', ['发布清单'])
  const member = sharedSpace(d, 'viewer', '财务制度')
  member.tenant = tenant
  member.access = 'read'
  pages(member, ['预算流程'])
  const closed = sharedSpace(d, 'owner', 'Acme 草稿')
  closed.tenant = tenant
  if (how === 'many') {
    // A hundred members and three groups, a hundred more people to add, and a hundred open spaces.
    const LONG = 'Maximiliane Alexandrina von Hohenstaufen-Wittelsbach'
    const family = ['王', '赵', '孙', '周', '吴', '郑', '冯', '蒋', '沈', '韩']
    for (let i = 0; i < 200; i++) {
      const name = i % 7 === 3 ? `${LONG} ${i}` : `${family[i % 10]}小${'明红华强丽'[i % 5]} ${i}`
      const p = addPerson(d, i % 7 === 3 ? `maximiliane.alexandrina.hohenstaufen${i}` : `person${i}`, { name })
      d.admin.members[tenant]!.push({ ...d.admin.members[tenant]![0]!, userId: p.id, role: 'member' })
      if (i < 100) d.area.members[own.info.id]!.push({ userId: p.id, role: i % 3 ? 'viewer' : 'editor' })
    }
    for (const name of ['市场与品牌传播及国际合作事务联合工作组（亚太区与欧洲区）', `Research ${LONG}`, '财务组'])
      d.area.spaceGroups[own.info.id]!.push({ groupId: addGroup(d, name, [chen.id]).id, role: 'viewer' })
    for (let i = 0; i < 100; i++) opened(`资料库 ${i + 1}`, i % 2 ? 'read' : 'edit', '📚', ['说明'])
  }
  if (how === 'limited')
    (d.admin.tenantRules[tenant] ??= {})['sharing.maxEdit'] = {
      value: 'members',
      lower: { mode: 'tighten' },
      inEffect: true,
      siteLocked: false,
    }
  if (how === 'forced')
    (d.admin.tenantRules[tenant] ??= {})['sharing.spaceDefault'] = {
      value: 'organizationRead',
      lower: { mode: 'lock' },
      inEffect: true,
      siteLocked: false,
    }
}

// MOCK_MODE picks what the fixtures play:
//   single (default)  one space, no sign-in, as `serve --space`
//   accounts          sign-in with the seeded administrator, an invite and two sign-in providers
//   setup             accounts mode with no user yet: the first-run page
//   local             single-user as `serve --data` plays it: several local spaces to switch between, make, make of an
//                     existing folder (a path; "/missing/x" does not exist, the home folder "/home/demo" and
//                     the engine's own folder are refused, a folder of an existing space is "exists"), rename and remove
//                     (the files of an adopted folder are never deleted: external_path). MOCK_NO_SPACES=1: none yet
//                     MOCK_PHONE=1: a phone's engine instead: no folders and no repositories, and to-dos of its own
// In accounts mode some more can be switched on, each by an environment variable:
//   MOCK_PHONE=1|many  a phone's app in its account place, whose own place has two spaces and a few to-dos that can be
//                    copied to the account (api/fixtures/localPlace.ts); `many`: a hundred spaces
//   MOCK_STORAGE=1|many|one|local  with MOCK_PHONE: the app keeps spaces: six, 200, or a single small one on a computer;
//                    `local`: the page is of the device's own place
//   MOCK_ATTACHMENTS=disk  the spaces keep their attachments on the server's disk;
//                    all have files no page refers to and one that was removed and can be brought back
//   MOCK_CLOUD=limit|none|near|over|many  what the person's spaces take on the server (Settings, Storage, Cloud)
//   MOCK_RELAY=1      the administrator's address is a relay address of Apple that Apple no longer forwards to
//   MOCK_MANY_SPACES=1  the administrator has 24 more spaces of their own (some pinned, some visited, a few with accents in
//                    the name): the switcher has a search box, the pinned and the recent ones, and "All spaces"; most have pages that say
//                    "notes", so a search of every space has several groups and goes on ("Search more spaces")
//   MOCK_MENU=one|few|big  what the space menu holds: `one`: the person has one space only; `few` and `big` (with MOCK_ORGS): Acme
//                    has three spaces with icons, or 236 of them (with MOCK_MANY_ORGS also the organizations' search)
//   MOCK_MANY_FOLDERS=1  the first space has 40 more folders (the first with 15 subfolders, a few with accents in the name):
//                    the sidebar lists twelve and "All folders", a page with a search
//   MOCK_CONNECT=1   a space for each state of a connection to a repository (data/connect.ts, CONNECT_SCENES) and of a
//                    storage move (data/moves.ts, MOVE_SCENES), named by it; each stays as it is, but for a retry. An
//                    address with "slow", "unreached", "expired" or "denied" in it plays the case as it runs
//   MOCK_REMOTE=ok|offline|rewritten|error  the first space follows a remote repository in that state
//   MOCK_APP_SIGNIN=refused|no-address|expired  how the sign-in of an app fails: the server allows no app; it has no public
//                    address, so an app cannot sign in to it; or each sign-in has ended before the person is done.
//                    Without it an app signs in to the end, but not with a provider
//   MOCK_DISABLED=1  the administrator's account is disabled: signing in gives the restricted session, and the app its one
//                    page (Download my account data, Sign out)
//   MOCK_PUBLISH=1  the first space is published under "handbook" and its first three pages are public: the globe in the lists,
//                    the page menu's address, the publishing settings with a list, and an administrator's takedown
//   MOCK_READ_ONLY=bytes|pages|tenant  the first space is read only over a quota (its owner's disk, its owner's pages, or the
//                    organization's disk): the bar above its pages, pages that open read only, no new page, and a draft in the
//                    page "Draft in progress" (seeded) that can still be typed in and is not saved as a version
//   MOCK_FILTER=1|many  the word filter: words in every list (Administration, Reports, Word filter), a report by the
//                    filter, and with MOCK_PUBLISH=1 two public pages that are not shown, a public title that is not and
//                    the notice; `many`: a thousand refused words and sixty pages. Without it, too, text and names with
//                    "zzrefuse" or "违禁示例" are refused
//   MOCK_BLOCKING=1|many  blocked people, and invitations to spaces: three that wait for the administrator (with their
//                    notices), two people and two addresses invited to "家庭账本" (which the administrator owns),
//                    one more invitation to the administrator's address (the stop page of its mail is /mail/stop#x), and olive shares "团队" and
//                    a page, so blocking her lists them; `many`: a hundred blocked people and twelve invitations
//   MOCK_GITHUB=connected  the administrator has connected their GitHub account (Settings, Profile offers its picture)
//   MOCK_OAUTH=1     the server has an authorization server: a consent page to look at, and a connected app
//   MOCK_THIRD_PARTY=1        Third-party apps and tokens (accounts): connected apps of the administrator and of others, tokens, the
//                    consent page at /oauth/consent?req=dev and the notices of a disconnection. Flags, separated by
//                    commas, instead of `1`: `many` (more than a hundred of everything), `limited` (the site allows
//                    reading only, listed apps and 90 days; with MOCK_ORGS, an organization sees that), `read` (the site
//                    allows reading only), `listed` (the site allows two listed apps), `off` (third-party apps
//                    off), `refused` (the app of the consent page is not allowed)
//   MOCK_EMAILS=1    mail is on, an account may have several addresses, and the administrator has two
//   MOCK_HOSTS=1|on-host  with MOCK_ORGS: organizations' own addresses (5.14). The site serves organizations under
//                    notes.example.test and its server is app.notes.example.test; Acme has three of its own hosts (one verified,
//                    one unverified whose record "Check now" finds, one whose record went missing): Settings, Hosts in its
//                    console. Northwind is served at northwind.example: choosing it in the switcher asks for a handoff and
//                    navigates there, . `on-host`: the page is on Acme's host (the session
//                    says so: Acme's name on the sign-in pages, and every other place is reached through the app's host)
//   MOCK_ORGS=1      mail, tenants, registration and creating one's own organization are on; the administrator
//                    also administers two tenants of their own (the console's scope selector); the second one
//                    asks for a verification (a lock in the switcher, and the verification step)
//   MOCK_SHARING=1|limited|forced|many  with MOCK_ORGS: spaces of Acme open to the organization. Two the administrator is no
//                    member of (one reads, one edits and is in their list), one they only read as a member, and their own
//                    "Acme 手册" open for reading; "Acme 草稿" is not open. `limited`: Acme lets nobody edit by it, so
//                    the one chosen for editing is not in effect; `forced`: Acme opens every space for reading;
//                    `many`: a hundred members, a hundred people to add and a hundred open spaces
//   MOCK_SPACE_LINK=1|closed|organization|limited  with MOCK_ORGS: a whole space by its link. "Acme 手册", which the
//                    administrator manages, is open to anyone signed in with its link (`closed`: to its members only,
//                    `organization`: to Acme; `limited`: Acme allows no link any more). To look as an outsider: two spaces
//                    of an organization the administrator is not in, one to read (/s/01FDEMOLINKR) and one to edit
//                    (/s/01FDEMOLINKE), both in "Shared with me"; the log prints their links.
//   MOCK_PAGE_SHARING=1  pages shared on their own (docs/api.md, "Sharing one page, and links"): the first space's "发布计划" is
//                    open by a link a hundred people opened, its "周末徒步" had a link that ended; a hundred and two pages of
//                    somebody else's space are in "Shared with me". The log prints the links to open as a stranger
//   MOCK_MANY_ORGS=1 with MOCK_ORGS: the administrator is in eight more organizations (ten, with the personal home eleven
//                    places: the switcher has a search box past eight), one of them with a long name. The log prints
//                    links to a space of Acme, Northwind (which asks for a verification) and the home: opened while the
//                    tab is in another organization, each moves the tab to its organization
//   MOCK_EMERGENCY=1 with MOCK_ORGS: the administrator is an emergency account of Acme and of Northwind (whose single
//                    sign-on is asked for: the verification step offers "Emergency access", which opens its administration
//                    for an hour, under a bar that says so); the first administrator of each is ready (has a passkey), the
//                    second administrator of Acme has no passkey (not ready)
//   MOCK_SCOPED=1    with MOCK_ORGS: the session is for Acme alone, as after a sign-in through its single sign-on (the
//                    scoped-session bar on top, and the rest of the account answering session_scoped); the page opens
//                    signed in, and "Sign in with your password" in the bar ends it for the full sign-in
//   MOCK_OWN_SPACES=1|many|assets  the person has spaces of their own with a last day for a repository (six, or 100 with
//                    long names), and others and an organization are not done (存储与同步 → 尚未完成); `assets`: only the
//                    attachments are asked for; `assets-late`: the same, one of nine past its day. A repository name with "large", "taken" or "history" in it fails its move
//   MOCK_PRESSURE=normal|elevated|high|critical  the storage pressure the budget part shows (elevated by default);
//                    in critical an upload and a new space answer 503 temporarily_unavailable (as the site administrator, with
//                    the cause; MOCK_TENANT_ADMIN=1 as a tenant administrator, told the site's was notified). Change it while
//                    the mock runs: curl -X PUT -H 'content-type: application/json' -d '{"band":"critical"}' <origin>/api/_mock/pressure
//   MOCK_MOVES=1     with MOCK_ORGS: Acme stores new spaces at its own storage target, and three of its spaces are still on the
//                    server: the "To move" part (存储与同步 → 待迁移) lists them, and a space's sync settings offer the move; a move
//                    lasts five seconds. MOCK_MOVES=unusable: the target is missing, so nothing can be moved;
//                    MOCK_MOVES=many: a hundred spaces, all of them on their way (some done, two failed, two uploading)
//   MOCK_TRAFFIC=empty  no public site has sent anything (Administration, Statistics, Public traffic); otherwise a few have
//   MOCK_USAGE=empty|off|many  the usage overview (Administration, Statistics, Usage) has counted nothing yet, or is switched off;
//                    otherwise it has two months of made-up counts
//   MOCK_WORK=1|many  the system's status (Administration, System status) has something in every place, and 40 background jobs;
//                    `many`: 400 of them. Without it the server is quiet
//   MOCK_DROP=empty  the drop area (中转站) has nothing in it; otherwise it has a few items of every kind. The live stream is
//                    served too: a change in one tab shows in another
//   MOCK_EXPORTS=jobs  the person has exports made in the background (My exports: one of each state), and a folder or a space
//                    export is over the limits, so the dialogs offer "Prepare in the background"; MOCK_EXPORTS=none: the page is empty
//   MOCK_HOME=clean  the administration's home (/admin, and /admin/t/<id> in an organization) has nothing wrong: no problem to
//                    act on, nobody near a limit, no sensitive action; without it the home has something wrong in every place
//   MOCK_REPORTS=empty  no report waits for the site's administrators (nor, with MOCK_ORGS, for Acme's); otherwise there are a few of every kind
//   MOCK_CONTACT=<address>  where people reach the administrators, an email address or an https page; `none` for none, which
//                    the status page warns of
//   MOCK_INVITE=mailed|mailed-held|copied|held|recycled|off  with MOCK_MODE=accounts: the invitation (/invite#invite-token)
//                    is Acme's and names an address. mailed: a link that proves it; mailed-held: the same, an account has the
//                    address; copied: a code proves it first (123456), then the form; held, recycled: a code, then "an account
//                    exists" or "in the recycle bin"; off: the address cannot be proved
//   MOCK_TENANT_ADMIN=1  the administrator is a tenant administrator, not a site administrator
//   MOCK_NARROW_ROLE=1   with MOCK_MEMBER_ADMIN: the role in Acme only reads
//   MOCK_MEMBER_ADMIN=1  with MOCK_ORGS: a plain member who administers only Acme (the console opens in its scope)
//   MOCK_BRANDS=1        accounts: Google, Apple and GitHub sign-in beside a custom one, and the links to sign up and reset
//   MOCK_SSO_DOMAINS=1   two email domains routed to single sign-on: the sign-in page asks for the address first
//   MOCK_REVERIFY=passkey,password,email  the session is not fresh: each high-risk action (the password, a passkey, an
//                    address, a token, a linked sign-in, approving an app, an organization's provider or domain) asks to
//                    verify again with those ways, and asks again after each one. `signin` alone is the way for someone
//                    whose way in is a provider. In the dialog: the code mailed is 123456, the password "wrong" is wrong
//                    and "slow" is a cool-down
//   MOCK_JOIN=1      Acme's registration mode is invite, and acme.example joins people to Acme at sign-up (3.6 d5); the waiting page
//                    of a request is /register/waiting#demo-join
//   MOCK_TERMS=site|org|agreed  terms that changed (5.14): `site`: the site's terms have a version the administrator has not agreed to
//                    (the page that asks for it, in place of the app); `org` (with MOCK_ORGS): Acme's terms have one (the page in
//                    Acme's context, the personal home and the other organizations go on); `agreed`: both have a version and the
//                    administrator agreed, so the settings show how many have (the notice to everyone is a checkbox beside the
//                    version). The links are example.test pages. Agreeing in the page works; the sign-out too
//   MOCK_APPROVAL=1  registration.approval is on for the site and, with MOCK_ORGS, for Acme (whose domains feature is off): the
//                    site console has "Requests to join" under Users (two waiting), and Acme's console lists its requests
//                    on the sign-in page
//   MOCK_VIEWAS=...  administrators' views of people (5.14 part 4), a comma-separated list of: `approval`: views and exports of a
//                    person's data need a second administrator (a stand-in approves ten seconds after it is asked; `deny` makes
//                    it deny, `hold` keeps it waiting for ever); `consent`: the person is asked first (a stand-in agrees ten
//                    seconds after; `decline` makes it decline, `hold` keeps the view waiting); `after`: the person is told
//                    once the view starts; `approvals`: two requests of another administrator wait for the signed-in one
//                    (Users, Approvals); `asked`: a request to view the app as the signed-in person waits for their answer
//                    (the dialog, and the notice with Agree and Decline). The view is opened from a person's page.
// The first space has some files no page refers to (the check page lists them, and a clean-up removes them) and one
// that was removed a day ago (the list of removed files).
function seedAttachments(d: FixtureData, space = d.spaces[0]) {
  const day = 86_400_000
  const file = (path: string, bytes: number, days: number) => ({
    kind: 'unreferenced_attachment' as const,
    path,
    message: 'No page refers to this file.',
    rev: '',
    detail: { path, bytes, since: new Date(Date.now() - days * day).toISOString() },
    fix: null,
  })
  space.checks.push(
    file('assets/01FX00000A/photo-3f9a1c2b.png', 184_320, 41),
    file('assets/01FX00000A/scan of the contract, signed copy-77d0e1aa.pdf', 5_242_880, 12),
    file('assets/01FX00000B/diagram-a1b2c3d4.svg', 2_048, 9),
    file('assets/01FX00000C/recording-9c8b7a6d.mp3', 31_457_280, 95),
    file('assets/01FX00000C/一张很长很长很长的图片文件名用来看看换行是否正常-12ab34cd.jpg', 912_384, 30),
  )
  space.removedAttachments.push({
    path: 'assets/01FX00000D/old-draft-image-5e6f7a8b.png',
    bytes: 65_536,
    removedAt: new Date(Date.now() - day).toISOString(),
    removedBy: 'Tang',
    commit: '3f2a9c0d1b7e4a5f6c8d9e0a1b2c3d4e5f60718a',
  })
  space.attachmentKeeps = { 'assets/01FX00000B/diagram-a1b2c3d4.svg': 'referenced' }
}

// MOCK_OWN_SPACES (see above).
function seedOwnSpaces(d: FixtureData, kind: string) {
  if (!['1', 'many', 'assets', 'assets-late'].includes(kind))
    throw new Error('MOCK_OWN_SPACES must be 1, many, assets or assets-late')
  const before = d.spaces.length
  sceneOfOwnSpaces(d, kind === 'many' ? 100 : kind === 'assets-late' ? 9 : 6, Date.now())
  if (kind.startsWith('assets'))
    for (const s of d.spaces.slice(before)) {
      const rec = d.area.own.spaces[s.info.id]!
      // Its notes are in a repository already; files it has are on the server.
      delete rec.deadline
      d.area.remotes[s.info.id] = {
        assets: null,
        remote: {
          url: `https://github.com/kazuhahub/${s.info.id.toLowerCase()}.git`,
          branch: 'main',
          provider: 'github',
          credential: { type: 'token', username: '' },
          state: 'ok',
          error: '',
          errorCode: '',
          rewritten: null,
        },
      }
      s.apart = { files: rec.assetFiles!, bytes: rec.assetBytes! }
    }
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const due = (spaces: number, assets: number, days: number): StorageDue => ({
    missing: [...(spaces ? (['notes'] as const) : []), ...(assets ? (['assets'] as const) : [])],
    dueSpaces: spaces,
    dueAssets: assets,
    deadline: spaces ? day(days) : null,
    assetsDeadline: assets ? day(days) : null,
    until: null,
    reason: '',
  })
  const others = d.auth.users.filter((u) => u.id !== d.auth.users[0]!.id)
  others.slice(0, 4).forEach((u, i) => (d.area.own.people[u.id] = due(i % 3, (i + 1) % 2, i === 0 ? -3 : 12 * i)))
  for (const t of d.admin.tenants.slice(0, 2)) d.area.own.organizations[t.id] = due(3, 2, 20)
}

// MOCK_MOVES=many (see above): a hundred spaces of the organization in the middle of moving all of them.
function seedManyMoves(d: FixtureData, tenant: string) {
  const kinds = ['会议记录', '产品手册', '研究笔记', '客户支持', '设计规范']
  for (let i = 0; i < 100; i++) {
    const name =
      i === 13
        ? '市场部 2026 年度品牌活动策划、供应商往来与复盘资料汇总（含历史版本与附件）'
        : `${kinds[i % kinds.length]} ${i + 1}`
    const s = sharedSpace(d, 'owner', name)
    s.tenant = tenant
    const scene = i < 12 ? 'moved' : i < 14 ? 'failed' : i < 16 ? 'uploading' : i < 17 ? 'waiting' : 'queued'
    sceneOfMove(d, s.info.id, scene, Date.now())
  }
}

export function optionsFromEnv(): FixtureOptions {
  const mode = process.env.MOCK_MODE ?? 'single'
  if (mode === 'single') return { data: (d) => (seedAttachments(d), seedSchedule(d)) }
  if (mode === 'local') {
    if (process.env.MOCK_PHONE !== '1') return { local: true, data: seedLocal }
    return { local: true, data: (d) => (seedLocal(d), (d.auth.local = { multiSpace: true, todos: true })) }
  }
  if (mode !== 'accounts' && mode !== 'setup')
    throw new Error(`MOCK_MODE must be single, accounts, setup or local, not ${mode}`)
  // MOCK_BRANDS=1: Google, Apple and GitHub beside a custom provider, and the links to registration and password reset.
  const brands = process.env.MOCK_BRANDS === '1'
  return {
    mode: 'accounts',
    setup: mode === 'setup',
    providers: brands
      ? [
          { slug: 'google', kind: 'oidc', name: 'Google', icon: 'preset:google', order: 0 },
          { slug: 'apple', kind: 'oidc', name: 'Apple', icon: 'preset:apple', order: 1, native: 'apple' },
          { slug: 'github', kind: 'github', name: 'GitHub', icon: 'preset:github', order: 2 },
          { slug: 'company', kind: 'oidc', name: '示例单点登录', order: 3 },
        ]
      : [
          { slug: 'company', kind: 'oidc', name: '示例单点登录', order: 0 },
          { slug: 'campus', kind: 'saml', name: 'Campus login', order: 1 },
        ],
    invite: { token: INVITE_TOKEN, role: 'member', ...addressedInvite() },
    ...(process.env.MOCK_SSO_DOMAINS === '1' ? { ssoDomains: SSO_DOMAINS } : {}),
    // The administration console has people, a group, a plan and a space to show; the settings have a shared space.
    data:
      mode === 'setup'
        ? undefined
        : brands
          ? (d) => {
              seedAccountsAsAsked(d)
              d.auth.forgot = true
              d.auth.register = true
            }
          : seedAccountsAsAsked,
  }
}

function seedAccountsAsAsked(d: FixtureData) {
  seedAccounts(d)
  if (process.env.MOCK_ATTACHMENTS === 'disk') seedApart(d)
  // After the organizations, which may not be done either.
  if (process.env.MOCK_OWN_SPACES) seedOwnSpaces(d, process.env.MOCK_OWN_SPACES)
}

// MOCK_ATTACHMENTS=disk (see above).
function seedApart(d: FixtureData) {
  d.spaces.forEach((s, i) => (s.apart = { files: 128 - (i % 100), bytes: 734_003_200 - (i % 100) * 1_048_576 }))
  for (const s of d.spaces) {
    seedAttachments(d, s)
    for (const r of s.removedAttachments) r.commit = null
  }
}

// MOCK_INVITE (see above): how the invitation's address stands.
function addressedInvite() {
  const as = process.env.MOCK_INVITE
  if (!as) return {}
  const scenes = {
    mailed: { proof: 'done', account: 'none' },
    'mailed-held': { proof: 'done', account: 'exists' },
    copied: { proof: 'code', account: 'none' },
    held: { proof: 'code', account: 'exists' },
    recycled: { proof: 'code', account: 'deleted' },
    off: { proof: 'off', account: 'none' },
  } as const
  if (!Object.hasOwn(scenes, as)) throw new Error(`MOCK_INVITE must be one of ${Object.keys(scenes).join(', ')}`)
  return {
    tenant: { id: '01TNACME01', slug: 'acme', name: 'Acme' },
    fill: { name: '', email: 'lin.xiaoyu@example.com' },
    ...scenes[as as keyof typeof scenes],
  }
}

// Local mode has the space the engine made on the first start, and one made of a folder of the person's.
function seedLocal(d: FixtureData) {
  if (process.env.MOCK_NO_SPACES === '1') {
    d.spaces.length = 0
    return
  }
  seedAttachments(d)
  d.spaces[0].info.name = 'My notes'
  d.spaces.push(emptySpace({ id: '01FSRESEAR', name: 'Research', path: '/home/demo/Documents/research notes' }))
  giveSpaceIcon(d, '01FSRESEAR', { emoji: '🔬' })
}

// MOCK_SSO_DOMAINS=1: two verified domains routed to an organization's single sign-on, so the sign-in page asks for
// the address first: acme.example requires it, beta.example only offers it.
const SSO_DOMAINS: NonNullable<FixtureOptions['ssoDomains']> = {
  'acme.example': {
    slug: 'acme-entra',
    kind: 'oidc',
    name: 'Acme Entra ID',
    icon: 'preset:microsoft',
    start: '/api/auth/oidc/acme-entra/start',
    enforced: true,
  },
  'beta.example': {
    slug: 'beta-sso',
    kind: 'saml',
    name: 'Beta 单点登录',
    icon: '',
    start: '/api/auth/saml/beta-sso/start',
    enforced: false,
    organization: { name: 'Beta Corp' },
  },
}

// The spaces whose plain links the log prints (MOCK_MANY_ORGS), by organization.
const deepLinks: Record<string, string> = {}

const REMOTE_STATES = ['ok', 'offline', 'rewritten', 'error'] as const

// The person's exports made in the background, one of each state, and a limit low enough that a folder is a job.
function seedExports(d: FixtureData) {
  const me = d.auth.users[0]!.id
  const now = Date.now()
  const day = 86_400_000
  const at = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const space = { id: d.spaces[0]!.info.id, name: d.spaces[0]!.info.name, open: true }
  const base = { owner: me, kind: 'space' as const, space, folder: '', error: '', warnings: [] as string[], missing: 0 }
  d.admin.exports.push({
    id: '01EJMOCKAD',
    tenant: '0000000000',
    madeBy: { id: me, username: d.auth.users[0]!.username },
    spaces: [{ space: space.id, name: space.name, spaceId: space.id, open: true }],
    history: false,
    state: 'ready',
    warnings: [
      `${space.name}: assets/01JD3K8Q7Z/film-3f9a1c2b.mp4: The attachment bucket could not give the attachment.`,
      `${space.name}: assets/01JD3K8Q7Z/street-7be01d44.jpg: The attachment bucket could not give the attachment.`,
    ],
    lacks: [
      { code: 'bucket', space: space.name, path: 'assets/01JD3K8Q7Z/film-3f9a1c2b.mp4' },
      { code: 'bucket', space: space.name, path: 'assets/01JD3K8Q7Z/street-7be01d44.jpg' },
    ],
    missing: 2,
    bytes: 42_300_000,
    created: at(now - day),
    expires: at(now + 6 * day),
    total: 1,
    done: 1,
    bytesDone: 0,
  })
  d.myExports.push(
    {
      ...base,
      id: '01EJMOCK01',
      state: 'ready',
      format: 'md',
      bytes: 18_423_000,
      created: at(now - 2 * day),
      finished: at(now - 2 * day + 90_000),
      expires: at(now + 5 * day),
    },
    {
      ...base,
      id: '01EJMOCK02',
      state: 'ready',
      format: 'site',
      folder: '工作/随笔',
      bytes: 5_600_000,
      warnings: [
        '工作/随笔/旅行.md: assets/01JD3K8Q7Z/film-3f9a1c2b.mp4',
        '工作/随笔/旅行.md: assets/01JD3K8Q7Z/street-7be01d44.jpg',
      ],
      missing: 2,
      created: at(now - 6 * day),
      finished: at(now - 6 * day + 60_000),
      expires: at(now + day / 2),
    },
    {
      ...base,
      id: '01EJMOCK03',
      state: 'running',
      format: 'md',
      bytes: 2_400_000,
      created: at(now - 60_000),
      expires: at(now + 7 * day),
    },
    {
      ...base,
      id: '01EJMOCK04',
      state: 'queued',
      format: 'site',
      bytes: 0,
      created: at(now - 30_000),
      expires: at(now + 7 * day),
    },
    {
      ...base,
      id: '01EJMOCK05',
      state: 'failed',
      format: 'md',
      bytes: 0,
      error: 'The exports already take the room they may. Delete one, or try again later.',
      errorCode: 'exports_full',
      created: at(now - 3 * day),
      finished: at(now - 3 * day + 20_000),
      expires: at(now + 4 * day),
    },
    {
      ...base,
      id: '01EJMOCK06',
      state: 'expired',
      format: 'md',
      bytes: 900_000,
      space: { id: 'gone', name: 'Old space', open: false },
      created: at(now - 9 * day),
      finished: at(now - 9 * day + 20_000),
      expires: at(now - 2 * day),
    },
  )
  exportLimits.files = 1
}

// MOCK_ANNOUNCEMENTS=1: a bar of each kind that has one, a general notice, a draft and a withdrawn one; =warning,
// =urgent, =general or =white: only that bar; =many: a hundred sent ones with long titles as well. The counts know 1,240
// more people with their devices. One is for the administrators of organizations on older phones: a request that says
// it is such a device (the header PetalBook-Client) gets it, this one does not.
function seedAnnouncements(d: FixtureData, which: string) {
  seedCrowd(d.announcing)
  const now = Date.now()
  const hour = 3_600_000
  const urgent = sentAnnouncement(
    'an_DEMOURGENT',
    'urgent',
    [
      '请尽快更新你的设备',
      '我们发现旧版应用中存在一个漏洞。\n\n## 需要做什么\n\n- 在所有设备上更新应用\n- 检查**登录记录**\n\n说明见 [安全公告](https://status.example.com/security)，或打开 [安全设置](/settings/security)。',
    ],
    [
      'Update your devices soon',
      'We found a vulnerability in older versions of the app.\n\n## What to do\n\n- Update the app on every device\n- Check your **sign-in history**\n\nSee the [security notice](https://status.example.com/security).',
    ],
    now - 2 * hour,
  )
  const warning = sentAnnouncement(
    'an_DEMOWARNING',
    'warning',
    ['周六 22:00 起维护两小时', '维护期间无法保存与同步，已输入的内容会保留在此设备上。'],
    ['Maintenance on Saturday from 22:00', 'Saving and syncing pause for two hours.'],
    now - hour,
  )
  if (which === 'warning') return void d.announcements.push(warning)
  if (which === 'urgent') return void d.announcements.push(urgent)
  const general = sentAnnouncement(
    'an_DEMOGENERAL',
    'general',
    ['看板视图可以按成员分组了', '在看板的视图设置中选择分组方式。'],
    ['Boards can be grouped by member', 'Choose it in the view settings of a board.'],
    now - 3 * 24 * hour,
  )
  if (which === 'general' || which === 'white') {
    const color = which === 'white' ? 'white' : 'blue'
    return void d.announcements.push({ ...general, color, bar: true, barUntil: now + 7 * 24 * hour })
  }
  for (const [a, reads] of [
    [urgent, 1012],
    [warning, 871],
    [general, 640],
  ] as const) {
    a.reach = { people: 1240, devices: 1822 }
    a.read = Array.from({ length: reads }, (_, i) => `crowd-${i}`)
  }
  d.announcements.push(urgent, warning, general)
  d.announcements.push({
    ...sentAnnouncement(
      'an_DEMOUPDATE',
      'warning',
      ['请更新到新版本', '旧版本在弱网下可能存不上最新的更改。**请更新后继续使用。**'],
      ['Update to the new version', 'Older versions can fail to save on a weak connection. **Please update.**'],
      now - 48 * hour,
    ),
    conditions: {
      platforms: [
        { platform: 'android', from: '', below: '1.4.0' },
        { platform: 'ios', from: '', below: '1.4.0' },
      ],
      role: 'org_admin',
      langs: [],
    },
    reach: { people: 61, devices: 63 },
    read: Array.from({ length: 42 }, (_, i) => `crowd-${i}`),
  })
  d.announcements.push(
    announcement({
      id: 'an_DEMODRAFT',
      kind: 'warning',
      lang: 'zh-CN',
      updated: now - 30 * 60_000,
      texts: {
        'zh-CN': {
          title: '附件容量上限调整',
          body: '自下月起，单个附件的上限调整为 **50 MB**。\n\n- 已上传的附件不受影响\n- 详情见 [帮助](https://help.example.com/limits)',
        },
      },
    }),
    { ...general, id: 'an_DEMOWITHDRAWN', state: 'withdrawn', withdrawn: now - 24 * hour, updated: now - 24 * hour },
  )
  if (which === 'many')
    for (let i = 0; i < 100; i++)
      d.announcements.push(
        sentAnnouncement(
          `an_DEMO${String(i).padStart(3, '0')}`,
          'general',
          [`第 ${i + 1} 号公告：${'关于存储、同步与分享功能调整的详细说明'.repeat(3)}`, '正文'],
          [`Notice ${i + 1}: ${'about changes to storage, sync and sharing '.repeat(3)}`, 'Body'],
          now - (10 + i) * 24 * hour,
        ),
      )
}

// MOCK_FILTER (see above): the words are invented.
function seedFilter(d: FixtureData, many: boolean) {
  const long = (i: number) => `zz-long-invented-phrase-that-goes-on-and-on-and-on-to-the-end-${i}`.slice(0, 64)
  const extra = Array.from({ length: many ? 997 : 0 }, (_, i) => (i % 25 === 0 ? long(i) : `zzword${i}`))
  d.admin.filter.site = {
    refuse: ['zzblocked', '示例禁词', '另一个示例禁词', ...extra],
    flag: ['zzflag', '待查示例'],
    allow: ['zzrefusal'],
  }
  d.admin.filter.tenants['01TNACMEXX'] = { refuse: ['zzacme'], flag: ['内部示例'], allow: [] }
  // Two public pages whose latest version is refused (with MOCK_PUBLISH), and a public title that is.
  const space = d.spaces[0]!
  if (space.publishing.section.site) {
    space.publishing.section.title = 'Team handbook 违禁示例'
    const titles = ['春季活动安排', 'A very long title of a page about the plans for the spring gathering and more']
    for (let i = 0; i < (many ? 60 : 2); i++) {
      const id = `01FPWITHH${String(i).padStart(3, '0')}`
      const title = titles[i] ?? `示例页面 ${i + 1}`
      space.pages.push({
        id,
        folder: '',
        file: `${title}.md`,
        meta: { id, title, created: '2026-12-20', publish: true },
        body: i % 2 ? 'It says zzrefuse in the second line.\n' : '报名说明里写着违禁示例，需要改掉。\n',
        updated: Date.now() - (i + 1) * 3_600_000,
      })
      space.publishing.order.push(id)
      openWithSite(d, space, id)
    }
    addNotification(d, 'publishing_withheld', space.info.id, {
      space: space.info.name,
      page: '01FPWITHH000',
      title: titles[0],
      words: ['违禁示例'],
      count: many ? 60 : 2,
    })
  }
  const at = Date.now() - 3_600_000
  d.admin.reports.items.push({
    id: '01RPFILTER',
    kind: 'public_page',
    category: 'other',
    title: '春季招募',
    to: 'site',
    tenant: '0000000000',
    state: 'open',
    count: 1,
    url: '/p/handbook/spring',
    space: { id: space.info.id, name: space.info.name },
    page: '01PGFILTER1',
    person: null,
    organization: null,
    created: at,
    last: at,
    due: at + 72 * 3_600_000,
    held: false,
    outcome: null,
    entries: [{ user: null, category: 'other', filter: true, text: '待查示例\nzzflag', at }],
    copies: [
      { n: 1, format: 'markdown', rev: 'r1', at, editor: '', body: '# 春季招募\n\n待查示例，zzflag。\n', files: [] },
    ],
    owners: [],
    members: [],
  })
}

// Accounts mode starts with something to look at in the settings: another person who shares a space with the
// administrator (and the notification of it), a group, GitHub set up on the server, and a space with a problem.
// MOCK_BLOCKING (see above).
function seedBlocking(d: FixtureData, many: boolean) {
  const me = d.auth.users[0]!.id
  const long = '一个名字非常非常长的同事（用来看看换行是否正常）Alexandria Cassandra Montgomery-Weatherington'
  blockPeople(d, many ? 100 : 3, ['王小明', long, 'Sam Lee'])
  inviteMe(d, 'olive', 'editor', '周末徒步计划', '2026-12-24T09:00:00Z')
  inviteMe(d, 'liwen', 'viewer', '2027 年度产品规划与复盘资料汇总（含历史版本与附件）', '2026-12-22T09:00:00Z')
  for (let i = 0; i < (many ? 10 : 0); i++) inviteMe(d, `friend${i}`, 'viewer', `项目 ${i + 1}`)
  const mine = sharedSpace(d, 'owner', '家庭账本')
  const olive = d.auth.users.find((u) => u.username === 'olive')!
  d.area.members[mine.info.id] = [
    { userId: me, role: 'owner' },
    { userId: olive.id, role: 'editor' },
  ]
  inviteTo(d, mine.info.id, 'alexandra.konstantinopolous-vanderbilt@department-of-comparative-literature.example.edu')
  inviteTo(d, mine.info.id, 'zhang.wei@example.com', 'viewer', { at: '2026-11-01T09:00:00Z', days: -3 })
  // One to the administrator's own address, to answer on the list of spaces.
  const theirs = sharedSpace(d, 'viewer', '读书会资料')
  d.spaces = d.spaces.filter((s) => s !== theirs)
  d.admin.otherSpaces.push(theirs)
  d.area.members[theirs.info.id] = [{ userId: olive.id, role: 'owner' }]
  d.auth.users[0]!.emailVerified = true
  inviteTo(d, theirs.info.id, d.auth.users[0]!.email.toLowerCase(), 'viewer', { by: olive.id })
  const waiting = [addPerson(d, 'tang', { name: '唐果' }), addPerson(d, 'chen', { name: long })]
  waiting.forEach((u, i) =>
    d.area.spaceInvites.push({
      space: mine.info.id,
      name: mine.info.name,
      userId: u.id,
      role: i ? 'viewer' : 'editor',
      by: me,
      at: '2026-12-23T09:00:00Z',
    }),
  )
}

function seedAccounts(d: FixtureData) {
  seedAdminDemo(d)
  if (process.env.MOCK_RELAY === '1')
    Object.assign(d.auth.users[0]!, {
      email: 'x7k2m9q4tz@privaterelay.appleid.com',
      emailVerified: true,
      emailUndeliverable: true,
    })
  if (process.env.MOCK_ANNOUNCEMENTS) seedAnnouncements(d, process.env.MOCK_ANNOUNCEMENTS)
  // The drop area has a few items (MOCK_DROP=empty: none).
  if (process.env.MOCK_DROP !== 'empty') seedDrop(d.drop, d.auth.users[0]!.id, Date.now())
  if (process.env.MOCK_EXPORTS === 'jobs') seedExports(d)
  if (process.env.MOCK_PAGE_SHARING === '1') seedPageSharing(d)
  // Public sites and what they sent; with MOCK_ORGS one of them is Acme's (but not with MOCK_MOVES, which counts
  // Acme's spaces).
  const acme = process.env.MOCK_ORGS === '1' && !process.env.MOCK_MOVES ? '01TNACMEXX' : undefined
  if (process.env.MOCK_TRAFFIC !== 'empty') {
    seedTraffic(d, acme)
    // The first space's own, for its publishing settings (MOCK_PUBLISH=1 gives it a public name).
    d.admin.traffic.push({ space: d.spaces[0]!.info.id, days: d.admin.traffic[0]!.days })
  }
  if (process.env.MOCK_WORK) seedWork(d, Date.now(), process.env.MOCK_WORK === 'many' ? 400 : 40)
  // Who used which client. MOCK_USAGE=empty: nothing counted yet; off: the setting usage.overview is off.
  if (process.env.MOCK_USAGE !== 'empty') seedUsage(d.admin.usage)
  if (process.env.MOCK_USAGE === 'many') seedUsageVersions(d.admin.usage)
  if (process.env.MOCK_USAGE === 'off') d.admin.settings.find((s) => s.key === 'usage.overview')!.site.value = false
  seedAttachments(d)
  seedSchedule(d)
  // The to-dos with reminders point at the pages of the schedule folder, so they come after it.
  seedTodos(d.todos, d.auth.users[0]!.id, { ...d.spaces[0]!.info, tenant: d.spaces[0]!.tenant }, Date.now())
  if (process.env.MOCK_HOME === 'clean') homeClean(d)
  // The feedback dialog's link to public ideas and votes (the site's setting, empty by default).
  const ideas = process.env.MOCK_FEEDBACK_URL
  const publicUrl = d.admin.settings.find((s) => s.key === 'feedback.publicUrl')
  if (ideas && publicUrl) publicUrl.site.value = ideas
  // Reports for the site's administrators (MOCK_REPORTS=empty: none), and the address people write to (MOCK_CONTACT, an
  // address or an https page; `none` for none, which the status page warns of).
  if (process.env.MOCK_REPORTS !== 'empty') seedSiteReports(d.admin.reports.items, Date.now())
  const contact = d.admin.settings.find((s) => s.key === 'legal.contact')
  const written = process.env.MOCK_CONTACT ?? 'help@notes.example.test'
  if (contact && written !== 'none') contact.site.value = written
  // The help center (MOCK_HELP_URL, an https page; `none` for none).
  const centerAt = process.env.MOCK_HELP_URL ?? 'https://help.example.test/'
  // The site's own links (MOCK_LINKS): three as it comes, `none`, or `many` for as many as there may be, some with long names.
  const ownLinks = process.env.MOCK_LINKS ?? 'few'
  seedSiteLinks(
    d.admin.links,
    centerAt === 'none' ? '' : centerAt,
    ownLinks === 'none' ? 0 : ownLinks === 'many' ? 20 : 3,
  )
  const band = process.env.MOCK_PRESSURE
  if (band !== undefined) {
    if (!isBand(band)) throw new Error(`MOCK_PRESSURE must be normal, elevated, high or critical, not ${band}`)
    d.admin.pressureBand = band
  }
  const olive = addPerson(d, 'olive')
  // Some people have a picture, the others the default one (initials on a color).
  givePicture(d, olive.id)
  // Spaces with an icon of each kind (the rest have none).
  if (d.spaces[0]) giveSpaceIcon(d, d.spaces[0].info.id, { icon: 'book-open' })
  if (d.spaces[1]) giveSpaceIcon(d, d.spaces[1].info.id, 'picture')
  givePicture(d, '01FXMEMBR2')
  if (process.env.MOCK_MANY_SPACES === '1')
    addSpaces(d, 24, {
      pages: true,
      pinned: [3, 0, 7],
      visits: [5, null, 60, null, 120, 30, null, null, 1500, 2000, 300, 90, null, 10, 4000],
      names: ['Café notes', 'Résumé drafts', 'Zürich trip', 'Reading list', 'Garden', 'Recipes', 'Travel', 'Work log'],
    })
  if (process.env.MOCK_MANY_FOLDERS === '1')
    addFolders(d, 40, {
      kids: [15],
      names: ['Café notes', 'Résumé drafts', 'Zürich trip', 'A rather long folder name that goes on and on'],
    })
  const team = sharedSpace(d, 'editor', '团队')
  d.area.members[team.info.id] = [
    { userId: olive.id, role: 'owner' },
    { userId: d.auth.users[0].id, role: 'editor' },
  ]
  seedSharedPage(team, Date.now(), [olive.name, d.auth.users[0].name, 'Tang'])
  addNotification(d, 'invite', team.info.id, { space: '团队', role: 'editor', by: olive.name })
  addProblems(d, d.spaces[0].info, { no_id: 1 })
  addGroup(d, 'Engineering', [d.auth.users[0].id, olive.id]).adminIds.push(d.auth.users[0].id)
  githubProvider(d, process.env.MOCK_GITHUB === 'connected' ? 'connected' : 'app')
  // The App installed on the administrator's own account, and on two GitHub organizations of an organization.
  githubInstallations(d)
  githubPendingClaims(d)
  // A second provider of the site (a GitHub Enterprise Server) and an organization's own, which the site allows.
  githubProviderMore(d, 'corp')
  githubProviderMore(d, 'acme-ghes', { label: 'Acme GHES', name: 'Acme Notes', slug: 'acme-notes' }, true)
  d.area.connections.ownGithub = true

  // The administrator's account is disabled: signing in gives the restricted session, and the app its one page.
  const appSignIn = process.env.MOCK_APP_SIGNIN
  if (appSignIn === 'refused') d.admin.settings.find((s) => s.key === 'apps.access')!.site.value = 'refuse'
  else if (appSignIn === 'no-address') d.auth.publicUrl = ''
  else if (appSignIn === 'expired') d.auth.app = { attempts: {}, begins: [], devices: [], sessions: {}, lifetime: -1 }
  else if (appSignIn) throw new Error('MOCK_APP_SIGNIN must be refused, no-address or expired')
  if (process.env.MOCK_DISABLED) d.auth.users[0].disabled = true

  if (process.env.MOCK_PUBLISH) {
    const space = d.spaces[0]
    space.publishing.section = {
      ...space.publishing.section,
      site: true,
      slug: 'handbook',
      title: 'Team handbook',
      fields: ['tags'],
    }
    for (const p of space.pages.slice(0, 3)) {
      p.meta.publish = true
      space.publishing.order.push(p.id)
    }
  }
  if (process.env.MOCK_FILTER) seedFilter(d, process.env.MOCK_FILTER === 'many')

  const readOnly = process.env.MOCK_READ_ONLY
  if (readOnly) {
    const kinds = {
      bytes: { quota: 'bytes', scope: 'person', limit: 50 * 1024 * 1024, used: 61 * 1024 * 1024 },
      pages: { quota: 'pages', scope: 'person', limit: 2000, used: 2140 },
      tenant: { quota: 'bytes', scope: 'tenant', limit: 5 * 1024 ** 3, used: 5.4 * 1024 ** 3 },
    } as const
    if (!Object.hasOwn(kinds, readOnly))
      throw new Error(`MOCK_READ_ONLY must be bytes, pages or tenant, not ${readOnly}`)
    const space = d.spaces[0]
    space.info.readOnly = kinds[readOnly as keyof typeof kinds]
    const id = `01PGDRAFT1`
    const page = {
      id,
      folder: '',
      file: 'Draft in progress.md',
      meta: { id, title: 'Draft in progress', created: '2026-12-01' },
      body: 'What was saved.\n',
      updated: Date.now(),
    }
    space.pages.push(page)
    space.drafts[id] = {
      version: 'v1',
      baseRev: revOf(page),
      meta: page.meta,
      body: 'What was typed before the space went read only.\n',
      updated: Date.now(),
      first: Date.now(),
    }
  }

  // MOCK_OWN_LEVEL=off|suggest|new|all and MOCK_COOLDOWN=<hours>: what the settings say to a person who stores a space.
  const level = process.env.MOCK_OWN_LEVEL as OwnLevel | undefined
  const cooldown = process.env.MOCK_COOLDOWN
  if (level || cooldown)
    d.admin.storageRules = { ...(level ? { level } : {}), ...(cooldown ? { cooldownHours: Number(cooldown) } : {}) }

  if (process.env.MOCK_CONNECT === '1') {
    d.admin.storageEffective = { mode: 'tenant', target: 'tgt-acme', usable: true }
    for (const scene of CONNECT_SCENES)
      sceneOfConnect(d, sharedSpace(d, 'owner', `connect ${scene}`).info.id, scene, Date.now())
    for (const scene of MOVE_SCENES) sceneOfMove(d, sharedSpace(d, 'owner', `move ${scene}`).info.id, scene, Date.now())
  }
  const remote = process.env.MOCK_REMOTE
  if (remote) {
    if (!(REMOTE_STATES as readonly string[]).includes(remote))
      throw new Error(`MOCK_REMOTE must be ${REMOTE_STATES.join(', ')}, not ${remote}`)
    const state = remote as (typeof REMOTE_STATES)[number]
    d.spaces[0].info.sync = state
    d.area.remotes[d.spaces[0].info.id] = {
      assets: null,
      remote: {
        url: 'https://example.test/notes.git',
        branch: 'main',
        provider: 'git',
        credential: { type: 'token', username: '' },
        state,
        lastSync: '2026-11-25T10:00:00Z',
        error: state === 'error' ? 'authentication failed' : '',
        errorCode: state === 'error' ? 'auth' : '',
        rewritten: state === 'rewritten' ? { lastGood: 'a1b2c3d', remote: 'e4f5a6b' } : null,
      },
    }
  }
  if (process.env.MOCK_OAUTH === '1') {
    withAuthorizationServer(d)
    approveApp(d, 'Notes helper')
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
      user: { id: d.auth.users[0].id, name: d.auth.users[0].name },
    }
  }
  if (process.env.MOCK_EMAILS === '1') {
    d.auth.forgot = true
    Object.assign(d.auth.users[0], { email: 'admin@example.test', emailVerified: true })
    d.area.account.emails.push({
      email: 'work@example.test',
      primary: false,
      verified: false,
      created: '2026-11-01T00:00:00Z',
    })
  }
  if (process.env.MOCK_ORGS === '1') {
    d.auth.forgot = true
    d.auth.register = true
    d.auth.registerMode = 'open'
    d.auth.orgCreation = true
    for (const key of ['features.tenancy', 'features.orgCreation']) d.features[key] = true
    // What the administrator's verified address lets them join (Settings, Organizations): at once, by a request, and
    // through a single sign-on; and an invitation to Gamma that a signed-in person accepts as themself.
    d.auth.joinable = [
      {
        tenant: { id: '01TNGAMMA', slug: 'gamma', name: 'Gamma Labs' },
        domain: 'gamma.example',
        join: 'auto',
        request: null,
      },
      {
        tenant: { id: '01TNBETAX', slug: 'beta', name: 'Beta Corp' },
        domain: 'beta.example',
        join: 'request',
        request: null,
      },
      {
        tenant: { id: '01TNDELTA', slug: 'delta', name: 'Delta' },
        domain: 'delta.example',
        join: 'sso',
        request: null,
      },
    ]
    if (d.auth.invite) d.auth.invite.tenant = { id: '01TNGAMMA', slug: 'gamma', name: 'Gamma Labs' }
    const orgs: [string, string][] = [
      ['acme', 'Acme'],
      ['northwind', 'Northwind Traders International Holdings (Europe, Middle East and Africa)'],
    ]
    if (process.env.MOCK_MANY_ORGS === '1')
      orgs.push(
        ['harbor', 'Harbor Lights'],
        ['juniper', 'Juniper Studio'],
        ['kestrel', 'Kestrel Robotics'],
        ['lantern', 'Lantern Press'],
        ['meridian', 'Meridian Health Collaborative of Greater Metropolitan Areas'],
        ['nimbus', 'Nimbus Cloud'],
        ['orchid', '兰花实验室'],
        ['pioneer', 'Pioneer School'],
      )
    for (const [slug, name] of orgs) {
      const id = `01TN${slug.toUpperCase().padEnd(6, 'X').slice(0, 6)}`
      d.admin.tenants.push({ ...d.admin.tenants[0], id, slug, name, default: false, origin: 'admin' })
      // Acme has a logo; the others show the organization's icon.
      if (slug === 'acme') giveLogo(d, id)
      // Acme's administrators have feedback from its people to read (Administration, Feedback).
      if (slug === 'acme') seedOrgFeedback(d.admin.feedback.items, id)
      // And reports of what its people met.
      if (slug === 'acme') seedOrgReports(d.admin.reports.items, { id, name }, Date.now())
      d.admin.scopeTenants.push(id)
      // The organization's people are memberships of accounts of the personal home (3.7): an administrator first,
      // then a member who came in by an invitation, a viewer who is suspended, and so on.
      const roles = ['admin', 'member', 'viewer', 'member', 'member'] as const
      const vias = ['created', 'invite', 'domain', 'sso', 'request']
      d.admin.members[id] = d.auth.users.slice(0, 5).map((u, i) => ({
        userId: u.id,
        role: roles[i],
        via: vias[i],
        state: i === 2 ? 'suspended' : 'active',
        emergency: false,
        joined: `2026-11-0${i + 1}T09:00:00Z`,
      }))
      // Each organization has a space of its own: the switcher changes what the lists show (the personal home has
      // the administrator's own spaces, and nothing of an organization's).
      const own = sharedSpace(
        d,
        'owner',
        slug === 'acme' ? 'Acme 手册' : slug === 'northwind' ? 'Northwind 公告' : `${name} 笔记`,
      )
      own.tenant = id
      // A member of Acme's space holds its custom space role (the members page names it).
      if (slug === 'acme')
        d.area.members[own.info.id] = [
          { userId: d.auth.users[0]!.id, role: 'owner' },
          { userId: d.auth.users[2]!.id, role: '01JRACME03' },
        ]
      if (slug === 'acme' || slug === 'northwind') deepLinks[slug] = own.info.id
      if (slug === 'acme' && process.env.MOCK_SHARING) seedSharing(d, id, own, process.env.MOCK_SHARING)
      if (slug === 'acme' && process.env.MOCK_SPACE_LINK) seedSpaceLink(d, id, own, process.env.MOCK_SPACE_LINK)
      if (slug === 'acme' && ['1', 'unusable', 'many'].includes(process.env.MOCK_MOVES ?? '')) {
        d.admin.storageEffective = { mode: 'tenant', target: 'tgt-acme', usable: process.env.MOCK_MOVES !== 'unusable' }
        for (const extra of ['Acme 研究笔记', 'Acme 会议记录']) sharedSpace(d, 'owner', extra).tenant = id
        if (process.env.MOCK_MOVES === 'many') seedManyMoves(d, id)
      }
      // Acme has custom roles (the Roles page): two of its own and two of its spaces, one held by a member of its space.
      if (slug === 'acme') {
        d.features['features.customRoles'] = true
        // Acme's identity provider provisions it by SCIM (Settings, Provisioning): the switch on, a token that has been used and one that has not.
        ;(d.admin.tenantRules[id] ??= {})['features.scim'] = {
          value: true,
          lower: null,
          inEffect: true,
          siteLocked: false,
        }
        d.admin.scimTokens[id] = [
          {
            id: '01SCIMA001',
            name: 'Entra ID',
            prefix: 'pbs_Zk3QxR7a',
            createdBy: 'kazuha',
            created: '2026-11-20T08:00:00Z',
            lastUsed: '2026-12-09T22:15:00Z',
          },
          {
            id: '01SCIMA002',
            name: 'Okta (staging)',
            prefix: 'pbs_M9wTe4Lc',
            createdBy: 'kazuha',
            created: '2026-12-01T10:30:00Z',
            lastUsed: null,
          },
        ]
        const at = '2026-11-20T08:00:00Z'
        const make = (
          r: { name: string; scope: 'tenant' | 'space'; description: string; keys: string[]; people?: string[] },
          n: number,
        ) => ({
          id: `01JRACME0${n}`,
          scope: r.scope,
          name: r.name,
          description: r.description,
          keys: r.keys,
          created: at,
          updated: at,
          holders: (r.people ?? []).map((userId) => ({ kind: 'user' as const, id: userId, since: at })),
        })
        d.admin.roles[id] = [
          make(
            {
              name: '审计员 Auditors',
              scope: 'tenant',
              description: '读取审计日志和成员',
              keys: ['tenant.audit.read', 'tenant.users.read'],
              people: [d.auth.users[1]!.id],
            },
            1,
          ),
          make(
            {
              name: 'People and groups coordinator with a rather long name to see it cut',
              scope: 'tenant',
              description: '',
              keys: ['tenant.users.manage', 'tenant.groups.manage', 'tenant.invites.manage'],
            },
            2,
          ),
          make(
            {
              name: '版主 Moderator',
              scope: 'space',
              description: '编辑并管理成员，不改空间设置',
              keys: ['space.read', 'space.write', 'space.members.manage'],
            },
            3,
          ),
          make({ name: 'Commenter', scope: 'space', description: '', keys: ['space.read'] }, 4),
        ]
      }
      // Two people asked to join Acme by an address on its domain: the members page says they wait.
      if (slug === 'acme')
        d.admin.joinRequests[id] = ['bo.li', 'carla.ng'].map((name, i) => ({
          id: `01JRWAIT0${i + 1}`,
          username: '',
          name,
          email: `${name}@acme.example`,
          domain: 'acme.example',
          state: 'pending' as const,
          created: '2026-11-30T08:00:00Z',
          expires: '2026-12-30T08:00:00Z',
          decidedAt: null,
          decidedBy: null,
          user: null,
        }))
      // The second one requires its single sign-on: the switcher shows a lock, and choosing it the verification step.
      if (slug === 'northwind')
        d.auth.gates = {
          [id]: {
            code: 'tenant_sso_required',
            methods: ['sso', 'passkey'],
            start: '/api/auth/oidc/northwind-sso/start',
            provider: 'Northwind ID',
            ...(process.env.MOCK_EMERGENCY === '1' ? { emergency: true } : {}),
          },
        }
      if (process.env.MOCK_EMERGENCY === '1') {
        d.admin.members[id]![0]!.emergency = true
        // The emergency administrator is ready (an administrator with a passkey): that is what the switch is for.
        d.auth.users[0]!.passkeys = 1
        // A second administrator, who has no passkey: designating them is refused (not ready).
        if (slug === 'acme') {
          d.admin.members[id]![1]!.role = 'admin'
          d.auth.users[1]!.passkeys = 0
        }
      }
    }
  }
  // After the organizations, which have connections of their own.
  if (process.env.MOCK_THIRD_PARTY) seedThirdParty(d, process.env.MOCK_THIRD_PARTY.split(','))
  if (process.env.MOCK_APPROVAL === '1') {
    const waiting = (id: string, names: string[], domain: string) =>
      names.map((username, i) => ({
        id: `01JRAPPR${id.slice(-3)}${i}`,
        username,
        name: username,
        email: `${username}@${domain}`,
        domain: '',
        state: 'pending' as const,
        created: '2026-12-02T08:00:00Z',
        expires: '2027-01-01T08:00:00Z',
        decidedAt: null,
        decidedBy: null,
        user: null,
      }))
    const on = (key: string) => {
      const def = d.admin.settings.find((x) => x.key === key)
      if (def) def.site.value = true
    }
    on('registration.approval')
    d.admin.joinRequests['0000000000'] = waiting('0000000000', ['dana.wu', 'eli.park'], 'example.test')
    const acme = d.admin.tenants.find((x) => x.slug === 'acme')
    if (acme) {
      d.admin.tenantRules[acme.id] = {
        ...d.admin.tenantRules[acme.id],
        'registration.approval': { value: true, lower: null, inEffect: true, siteLocked: false },
        'features.domains': { value: false, lower: null, inEffect: true, siteLocked: false },
      }
      d.admin.joinRequests[acme.id] = waiting(acme.id, ['fay.lin'], 'acme.example')
    }
  }
  if (process.env.MOCK_TERMS !== undefined) {
    const mode = process.env.MOCK_TERMS
    if (!['site', 'org', 'agreed'].includes(mode)) throw new Error('MOCK_TERMS must be site, org or agreed')
    const me = d.auth.users[0]!
    const site = (key: string, value: string) => {
      const def = d.admin.settings.find((x) => x.key === key)
      if (def) def.site.value = value
    }
    site('legal.termsUrl', 'https://example.test/terms')
    site('legal.privacyUrl', 'https://example.test/privacy')
    if (mode === 'site' || mode === 'agreed') site('legal.version', '2026-12')
    if (mode === 'agreed') d.auth.termsAgreed[me.id] = { site: '2026-12' }
    if (mode === 'org' || mode === 'agreed') {
      if (process.env.MOCK_ORGS !== '1') throw new Error('MOCK_TERMS=org and agreed need MOCK_ORGS=1')
      const acme = d.admin.tenants.find((x) => x.slug === 'acme')!
      const rule = (value: string) => ({ value, lower: null, inEffect: true, siteLocked: false })
      d.admin.tenantRules[acme.id] = {
        ...d.admin.tenantRules[acme.id],
        'legal.version': rule('2026-12-acme'),
        'legal.termsUrl': rule('https://acme.example.test/terms'),
      }
      if (mode === 'agreed') Object.assign(d.auth.termsAgreed[me.id]!, { [acme.id]: '2026-12-acme' })
      // A second administrator of Acme agreed to the site's terms too: the counts are not all or nothing.
      if (mode === 'agreed' && d.auth.users[1]) d.auth.termsAgreed[d.auth.users[1].id] = { site: '2026-12' }
    }
  }
  if (process.env.MOCK_VIEWAS !== undefined) {
    const tokens = process.env.MOCK_VIEWAS.split(',').map((x) => x.trim())
    const known = ['approval', 'consent', 'after', 'deny', 'decline', 'hold', 'approvals', 'asked']
    const bad = tokens.filter((x) => !known.includes(x))
    if (bad.length > 0) throw new Error(`MOCK_VIEWAS: ${bad.join(', ')} is not one of ${known.join(', ')}`)
    const has = (x: string) => tokens.includes(x)
    const site = (key: string, value: unknown) => {
      const def = d.admin.settings.find((x) => x.key === key)
      if (def) def.site.value = value
    }
    const g = d.admin.safeguards
    const me = d.auth.users[0]!
    const other = d.auth.users[1] ?? me
    const third = d.auth.users[2] ?? other
    if (has('approval')) {
      site('admin.viewAs.approval', true)
      if (!has('hold')) {
        g.autoApproveMs = 10_000
        g.autoApprove = !has('deny')
      }
    }
    if (has('consent')) {
      site('admin.viewAs.notify', 'before')
      if (!has('hold')) {
        g.autoAgreeMs = 10_000
        g.autoAgree = !has('decline')
      }
    } else if (has('after')) site('admin.viewAs.notify', 'after')
    if (has('approvals')) {
      const now = Date.now()
      const ask = (id: string, kind: 'view_as' | 'export', reason: string, ago: number, held?: ApprovalExport) =>
        g.approvals.push({
          id,
          kind,
          tenant: { id: '0000000000', name: 'Default' },
          requester: { id: other.id, name: other.name },
          subject: { id: third.id, name: third.name },
          reason,
          created: now - ago,
          expires: now - ago + 24 * 3_600_000,
          state: 'pending',
          key: third.id,
          ...(held ? { export: held } : {}),
        })
      ask('ap_MOCK1', 'view_as', 'Support ticket 4812: the person cannot see their shared space', 2 * 3_600_000)
      ask('ap_MOCK2', 'export', '', 20 * 60_000, {
        spaces: [
          { id: 'sp1', name: 'Product handbook and onboarding checklists for new starters' },
          { id: 'sp2', name: 'Roadmap' },
        ],
        items: [{ id: 'it1', name: 'Old wiki' }],
        history: true,
      })
    }
    if (has('asked')) {
      const now = Date.now()
      const startsAt = now + 23 * 3_600_000
      const reason = 'Support ticket 4812: checking why the shared space looks empty'
      g.inbox.push({
        id: 'va_MOCK1',
        by: { name: other.name },
        reason,
        created: now - 3_600_000,
        startsAt,
        state: 'waiting',
      })
      addNotification(
        d,
        'viewed_as',
        'va_MOCK1',
        { by: other.name, reason, until: new Date(startsAt).toISOString(), pending: true },
        new Date(now - 3_600_000).toISOString(),
      )
    }
  }
  if (process.env.MOCK_HOSTS !== undefined) {
    if (process.env.MOCK_ORGS !== '1') throw new Error('MOCK_HOSTS needs MOCK_ORGS=1')
    if (!['1', 'on-host'].includes(process.env.MOCK_HOSTS)) throw new Error('MOCK_HOSTS must be 1 or on-host')
    const org = (slug: string) => {
      const t = d.admin.tenants.find((x) => x.slug === slug)
      if (!t) throw new Error(`MOCK_HOSTS: no ${slug} to give an address to`)
      return t
    }
    const acme = org('acme')
    const northwind = org('northwind')
    d.admin.hostBase = 'notes.example.test'
    d.admin.serverHost = 'app.notes.example.test'
    const at = '2026-11-20T08:00:00Z'
    const day = 86_400_000
    d.admin.hosts[acme.id] = [
      {
        ...newHost('docs.acme.example', at, at),
        state: 'verified',
        verifiedAt: at,
        nextCheckAt: new Date(Date.now() + day).toISOString(),
        url: 'https://docs.acme.example',
      },
      newHost('wiki.acme.example', at, new Date(Date.now() + 5 * day).toISOString()),
      {
        ...newHost('handbook.acme.example', at, at),
        state: 'missing',
        verifiedAt: at,
        missingSince: new Date(Date.now() - 2 * day).toISOString(),
        nextCheckAt: new Date(Date.now() + day).toISOString(),
        url: 'https://handbook.acme.example',
        lastCheck: {
          at: new Date(Date.now() - day).toISOString(),
          by: 'daily',
          result: 'missing',
          via: '',
          seen: [],
          error: '',
        },
      },
    ]
    d.admin.publishedHosts.push('wiki.acme.example')
    d.auth.tenantHosts[northwind.id] = 'northwind.example'
    if (process.env.MOCK_HOSTS === 'on-host') {
      d.auth.tenantHosts[acme.id] = 'localhost:5173'
      d.auth.host = { tenant: acme.id, slug: 'acme', name: 'Acme', app: 'app.notes.example.test' }
    }
  }
  if (process.env.MOCK_SCOPED === '1') {
    if (process.env.MOCK_ORGS !== '1') throw new Error('MOCK_SCOPED needs MOCK_ORGS=1')
    const acme = d.admin.tenants.find((tn) => tn.slug === 'acme')
    if (!acme) throw new Error('MOCK_SCOPED: no Acme to scope the session to')
    // Signed in already, through Acme's single sign-on: the session is for Acme alone until the person signs in fully.
    d.auth.signedIn = d.auth.users[0]!.id
    d.auth.scoped = acme.id
    // What the session may do is Acme's alone: its administrator, with nothing of the whole site.
    const me = d.auth.users[0]!
    me.siteAdmin = false
    me.permissions = (me.permissions ?? []).filter((k) => !k.startsWith('site.'))
    d.admin.scopeTenants = [acme.id]
  }
  if (process.env.MOCK_REVERIFY) {
    const methods = process.env.MOCK_REVERIFY.split(',').filter((m): m is ReverifyMethod =>
      ['passkey', 'password', 'email', 'signin'].includes(m),
    )
    if (methods.length === 0) throw new Error('MOCK_REVERIFY is a list of passkey, password, email and signin')
    d.auth.forgot = true
    Object.assign(d.auth.users[0], { email: 'admin@example.test', emailVerified: true })
    d.auth.reverify = reverifyData({
      methods,
      again: true,
      signin: methods.includes('signin')
        ? [{ slug: 'company', name: 'Google', icon: 'preset:google', start: '/api/auth/oidc/company/start' }]
        : [],
    })
  }
  if (process.env.MOCK_JOIN === '1') {
    d.auth.forgot = true
    d.auth.joinDomains['acme.example'] = { mode: 'request', tenant: { slug: 'acme', name: 'Acme' } }
    d.auth.joinWaiting['demo-join'] = {
      state: 'pending',
      tenant: { slug: 'acme', name: 'Acme Corporation International (Asia Pacific)' },
      email: 'margaret.oconnor-whitfield@engineering.acme.example',
      created: '2026-11-27T08:00:00Z',
      expires: '2026-12-27T08:00:00Z',
      decidedAt: null,
    }
  }
  if (process.env.MOCK_MEMBER_ADMIN === '1') {
    const me = d.auth.users[0]
    me.siteAdmin = false
    me.role = 'member'
    me.permissions = MEMBER_PERMISSIONS
    d.admin.scopeTenants = d.admin.scopeTenants.filter((id) => id.includes('ACME'))
    if (process.env.MOCK_NARROW_ROLE === '1')
      for (const id of d.admin.scopeTenants) d.admin.scopeKeys[id] = ['tenant.settings.read', 'tenant.users.read']
  }
  if (process.env.MOCK_TENANT_ADMIN === '1') {
    const me = d.auth.users[0]
    me.siteAdmin = false
    me.permissions = (me.permissions ?? []).filter((k) => !k.startsWith('site.'))
  }
  if (process.env.MOCK_BLOCKING) seedBlocking(d, process.env.MOCK_BLOCKING === 'many')
  if (process.env.MOCK_MENU) seedMenu(d, process.env.MOCK_MENU)
}

// MOCK_MENU (see above).
function seedMenu(d: FixtureData, how: string) {
  if (how === 'one') {
    d.spaces.splice(1)
    d.spaces[0]!.info.name = 'My notes'
    return
  }
  const acme = d.admin.tenants.find((tn) => tn.slug === 'acme')
  if (!acme) throw new Error('MOCK_MENU=few and MOCK_MENU=big need MOCK_ORGS=1')
  acme.name = 'Acme 设计'
  d.spaces = d.spaces.filter((s) => s.tenant !== acme.id)
  type Look = [string, string, IconColor]
  const looks: Look[] = [
    ['产品团队', 'users', 'blue'],
    ['客户项目 2026', 'briefcase', 'green'],
    ['品牌手册', 'book-open', 'orange'],
    ['年会筹备', 'plane', 'orange'],
    ['Acme roadmap with a rather long name', 'briefcase', 'purple'],
    ['面试题库', 'book-open', 'teal'],
    ['市场部周会', 'users', 'red'],
    ['客户访谈记录', 'book-open', 'orange'],
    ['大客户交付', 'briefcase', 'purple'],
    ['老客户回访', 'book-open', 'teal'],
  ]
  const count = how === 'big' ? 236 : 3
  const now = Date.now()
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  for (let i = 0; i < count; i++) {
    const [name, icon, color] = how === 'few' && i === 2 ? looks[3]! : (looks[i] ?? [`项目 ${i}`, 'folder', 'amber'])
    const s = sharedSpace(d, 'owner', name)
    s.info.id = `01FMENU${String(i).padStart(3, '0')}`
    s.tenant = acme.id
    giveSpaceIcon(d, s.info.id, { icon, color })
    if (how === 'big' && i < 3) Object.assign(s.info, { pinned: true, pinnedAt: ago(1000 - i) })
    if (how === 'big' && i >= 3 && i < 12) s.info.visitedAt = ago(i)
    if (how === 'few' && i === 2) s.info.storage = { cache: 'archived', assets: 'space', remote: null }
  }
}

export function mockApi(): Plugin {
  const options = optionsFromEnv()
  const fx = createFixtureServer(options)
  const delay = Number(process.env.MOCK_DELAY_MS ?? 0)
  const phone = options.mode === 'accounts' ? process.env.MOCK_PHONE : undefined
  const cloud = process.env.MOCK_CLOUD as CloudScene | undefined
  if (cloud) {
    if (!CLOUD_SCENES.includes(cloud)) throw new Error(`MOCK_CLOUD must be one of ${CLOUD_SCENES.join(', ')}`)
    const { usage, spaces } = cloudStorage(
      cloud,
      fx.data.spaces.slice(0, 2).map((s) => s.info),
    )
    fx.reply('GET', '/api/account/usage', usage)
    fx.reply('GET', '/api/account/usage/spaces', spaces)
  }
  const local = phone ? createLocalPlace(phone === 'many' ? 'many' : 'some') : null
  const room = local ? process.env.MOCK_STORAGE : undefined
  const engine = room && room !== 'local' ? mockDeviceEngine(room === 'many' ? 200 : room === 'one' ? 1 : 6) : null
  return {
    name: 'petalbook-mock-api',
    // MOCK_DOWNLOADS plays a desktop shell with downloads (downloadsShell.ts).
    transformIndexHtml() {
      const shell = local && phoneShell(!!engine, room === 'local' ? 'local' : 'account', room === 'one')
      if (shell) return [{ tag: 'script', children: shell, injectTo: 'head-prepend' }]
      const scene = process.env.MOCK_DOWNLOADS
      return scene ? [{ tag: 'script', children: downloadsShell(scene), injectTo: 'head-prepend' }] : []
    },
    configureServer(vite) {
      // The fixtures stand in for the server's log: where to start in each mode.
      vite.httpServer?.once('listening', () => {
        const origin = vite.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? ''
        if (options.mode !== 'accounts') return
        if (options.setup) console.log(`[mock] first run: ${origin}/setup#${SETUP_TOKEN}`)
        else {
          console.log(
            `[mock] sign in as ${MOCK_ADMIN.username} / ${MOCK_ADMIN.password}; invite link: ${origin}/invite#${INVITE_TOKEN}`,
          )
          if (process.env.MOCK_PAGE_SHARING === '1')
            for (const [who, link] of Object.entries(PAGE_LINKS))
              console.log(`[mock] a page's link (${who}): ${origin}/l/${link.id}#${link.key}`)
          if (process.env.MOCK_SPACE_LINK)
            for (const [who, link] of Object.entries(SPACE_LINKS))
              console.log(`[mock] a space's link (${who}): ${origin}/l/${link.id}#${link.key}`)
          if (process.env.MOCK_OAUTH === '1' || process.env.MOCK_THIRD_PARTY)
            console.log(`[mock] consent page: ${origin}/oauth/consent?req=dev`)
          if (process.env.MOCK_ORGS === '1')
            console.log(
              `[mock] a plain link to a space of another organization: ${origin}/s/${deepLinks.acme} (Acme), ${origin}/s/${deepLinks.northwind} (Northwind, which asks for a verification); an address of one: ${origin}/o/acme/, one that is not theirs: ${origin}/o/nowhere/`,
            )
        }
      })
      // The drop area's live stream: every open stream hears each change that is made through the mock (one person here).
      const streams = new Set<ServerResponse>()
      vite.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (engine && req.url?.startsWith('/device/api/')) {
          const sent = (await readBody(req)).toString('utf8')
          const out = engine(req.method ?? 'GET', req.url.slice('/device/api'.length).split('?')[0]!, sent)
          res.writeHead(out ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'PetalBook-API': '1' })
          return res.end(JSON.stringify(out ?? { error: 'not_found', message: 'No such endpoint.' }))
        }
        // MOCK_STORAGE=local: the page is of the device's own place, and everything it asks for is the local engine's.
        const own = room === 'local' && req.url?.startsWith('/device/api/') ? '/device/api' : '/device/local/api'
        if (local && req.url?.startsWith(`${own}/`)) {
          const body = (await readBody(req)).toString('utf8')
          if (delay > 0) await new Promise((r) => setTimeout(r, delay))
          const out = local.handle(req.method ?? 'GET', `/api${req.url.slice(own.length)}`, body)
          res.writeHead(out.status, {
            'Content-Type': out.bytes ? 'application/zip' : 'application/json; charset=utf-8',
            'PetalBook-API': '1',
          })
          return res.end(out.bytes ? Buffer.from(out.bytes) : JSON.stringify(out.body))
        }
        if (!req.url || !/^\/(api\/|mcp(\?|$)|\.well-known\/|oauth\/(token|revoke)$)/.test(req.url)) return next()
        if (req.method === 'GET' && req.url.split('?')[0] === '/api/drop/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store',
            Connection: 'keep-alive',
            ...fx.mark(req.url, { status: 200 }).headers,
          })
          res.write('retry: 5000\n: connected\n\n')
          streams.add(res)
          const alive = setInterval(() => res.write('event: alive\ndata: {}\n\n'), 25_000)
          req.on('close', () => {
            clearInterval(alive)
            streams.delete(res)
          })
          return
        }
        let body: Buffer
        try {
          body = await readBody(req)
        } catch {
          // As the server refuses a body that stands still.
          const late = fx.mark(req.url, {
            status: 408,
            body: { error: 'timeout', message: 'The request did not arrive in time.' },
          })
          res.writeHead(late.status, {
            ...late.headers,
            'Content-Type': 'application/json; charset=utf-8',
            Connection: 'close',
          })
          return res.end(JSON.stringify(late.body))
        }
        if (delay > 0) await new Promise((r) => setTimeout(r, delay))
        const headers = new Headers()
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
        const out = fx.handle(req.method ?? 'GET', req.url, body.toString('utf8'), headers, new Uint8Array(body))
        const dropChange = /^\/api\/drop(?:\/files)?(?:\/([^/?]+))?(?:\/inbox)?(?:\?|$)/.exec(req.url)
        if (dropChange && req.method !== 'GET' && out.status < 300 && dropChange[1] !== 'expiry') {
          const made = (out.body ?? {}) as { id?: string; kind?: string }
          const op =
            req.method === 'POST' && !req.url.includes('/inbox')
              ? 'added'
              : req.method === 'PATCH'
                ? 'changed'
                : 'removed'
          const id = dropChange[1] ?? made.id ?? ''
          for (const s of streams)
            s.write(`event: ${op}\ndata: ${JSON.stringify({ id, kind: made.kind ?? 'text' })}\n\n`)
        }
        res.statusCode = out.status
        for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v)
        if (out.bytes) return res.end(Buffer.from(out.bytes))
        if (out.status === 204 || out.status === 303) return res.end()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify(out.body))
      })
    },
  }
}
