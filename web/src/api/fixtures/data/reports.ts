// Reports (docs/api.md, "Reports and content rules"): what people reported to the site's administrators or to an
// organization's, with the copies kept. The demo has reports in English and in Chinese, open, overdue, held, closed and
// overturned, and a copy whose text looks like HTML, which every page must show as plain text.

import type {
  HandledBy,
  ReportAction,
  ReportCategory,
  ReportCopyFile,
  ReportEntry,
  ReportFacts,
  ReportKind,
  ReportOutcome,
  ReportPerson,
} from '../../types.ts'
import { HOME_ID } from '../places.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

export interface ReportCopyRec {
  n: number
  format: 'html' | 'markdown' | 'facts'
  // The version the copy is of: a report of the same one shares it.
  rev: string
  at: number
  editor: string
  // The document, the text, or the facts.
  body: string | ReportFacts
  files: ReportCopyFile[]
}
export interface ReportRec {
  id: string
  to: HandledBy
  // The organization that handles it (the personal home for the site's).
  tenant: string
  kind: ReportKind
  state: 'open' | 'closed'
  category: ReportCategory
  count: number
  title: string
  url: string
  space: { id: string; name: string } | null
  page: string
  person: ReportPerson | null
  organization: { id: string; name: string } | null
  // Milliseconds; the answer says them as RFC 3339.
  created: number
  last: number
  due: number
  held: boolean
  outcome:
    (Omit<ReportOutcome, 'at' | 'overturned'> & { at: number; overturned: { at: number; note: string } | null }) | null
  entries: (Omit<ReportEntry, 'created' | 'filter'> & { at: number; filter?: boolean })[]
  copies: ReportCopyRec[]
  owners: ReportPerson[]
  members: ReportPerson[]
}
export interface ReportStore {
  items: ReportRec[]
}
export const createReports = (): ReportStore => ({ items: [] })

// A public page as the server stores its rendering: the theme's own document, shortened.
export const publicPageCopy = (lang: string, site: string, title: string, paragraphs: string[]): string => {
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} – ${esc(site)}</title>
<style>:root{color-scheme:light dark}body{margin:0 auto;max-width:39rem;padding:20px 16px;font:17px/1.7 system-ui,sans-serif;overflow-wrap:anywhere}header{border-bottom:1px solid #8884;padding-bottom:8px;font-weight:600}</style></head>
<body><header>${esc(site)}</header><main><h1>${esc(title)}</h1>
${paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n')}
</main></body></html>`
}

const ADA = { id: 'user-ada', username: 'ada', name: 'Ada Lovelace' }
const GRACE = { id: 'user-grace', username: 'grace', name: 'Grace Hopper' }
const LIN = { id: 'user-lin', username: 'linxia', name: '林夏' }
const ZHOU = { id: 'user-zhou', username: 'zhouyu', name: '周屿' }
const VICTOR = { id: 'user-victor', username: 'victor88', name: 'Victor Lane' }
const ADMIN = { id: '01FXADMIN1', username: 'admin', name: '管理员' }

const rec = (r: Partial<ReportRec> & Pick<ReportRec, 'id' | 'kind' | 'category' | 'title' | 'created'>): ReportRec => ({
  to: 'site',
  tenant: HOME_ID,
  state: 'open',
  count: r.entries?.length ?? 1,
  url: '',
  space: null,
  page: '',
  person: null,
  organization: null,
  last: r.created,
  due: r.category === 'child_safety' ? r.created : r.created + 72 * HOUR,
  held: false,
  outcome: null,
  entries: [],
  copies: [],
  owners: [],
  members: [],
  ...r,
})
const closed = (at: number, actions: ReportAction[], note: string): ReportRec['outcome'] => ({
  actions,
  note,
  at,
  by: ADMIN,
  overturned: null,
})

// Demo reports for the site's administrators.
export function seedSiteReports(items: ReportRec[], now: number) {
  const dealsSpace = { id: '01SPDEALS1', name: '' }
  items.push(
    rec({
      id: '01RPSITE01',
      kind: 'public_page',
      category: 'spam',
      title: 'Win a phone today',
      url: '/p/daily-deals/win-a-phone-today',
      space: dealsSpace,
      page: '01PGDEALS1',
      count: 14,
      created: now - 80 * HOUR,
      last: now - 2 * HOUR,
      owners: [VICTOR],
      entries: [
        {
          user: ADA,
          category: 'spam',
          text: 'This page asks for a card number to “release” a prize. A friend was sent the link by email.',
          at: now - 80 * HOUR,
        },
        { user: LIN, category: 'spam', text: '冒充抽奖活动，索要银行卡信息。', at: now - 26 * HOUR },
        { user: GRACE, category: 'other', text: 'The same text is on three other addresses.', at: now - 2 * HOUR },
      ],
      copies: [
        {
          n: 1,
          format: 'html',
          rev: 'r1',
          at: now - 80 * HOUR,
          editor: '',
          body: publicPageCopy('en-US', 'Daily deals', 'Win a phone today', [
            'You are one of ten visitors chosen this morning.',
            'Pay a small delivery fee with your card within 15 minutes and the phone is yours.',
          ]),
          files: [{ name: 'prize.png', type: 'image/png', bytes: 481, kept: true }],
        },
        {
          n: 2,
          format: 'html',
          rev: 'r2',
          at: now - 2 * HOUR,
          editor: '',
          body: publicPageCopy('en-US', 'Daily deals', 'Win a phone today', [
            'This offer has ended. Come back tomorrow.',
          ]),
          files: [],
        },
      ],
    }),
    rec({
      id: '01RPSITE02',
      kind: 'page',
      category: 'child_safety',
      title: '夏令营照片',
      space: { id: '01SPCAMP01', name: '夏令营志愿者' },
      page: '01PGCAMP01',
      organization: { id: '01TNACMEXX', name: 'Acme' },
      created: now - 5 * HOUR,
      owners: [GRACE],
      entries: [
        {
          user: ZHOU,
          category: 'child_safety',
          text: '页面中有未经家长同意的儿童照片，请尽快核实。',
          at: now - 5 * HOUR,
        },
      ],
      copies: [
        {
          n: 1,
          format: 'markdown',
          rev: 'r1',
          at: now - 5 * HOUR,
          editor: 'Grace Hopper',
          body: '# 夏令营照片\n\n第一天的合影见附件，其余照片稍后上传。\n',
          files: [
            { name: 'day-1.png', type: 'image/png', bytes: 481, kept: true },
            { name: 'originals.zip', type: 'application/zip', bytes: 48_211_904, kept: false },
          ],
        },
      ],
    }),
    rec({
      id: '01RPSITE03',
      kind: 'person',
      category: 'harassment',
      title: 'Victor Lane',
      person: VICTOR,
      created: now - 20 * HOUR,
      entries: [
        {
          user: LIN,
          category: 'harassment',
          text: '多次将我加入名称带有辱骂内容的空间，退出后又重新加入。',
          at: now - 20 * HOUR,
        },
      ],
      copies: [
        {
          n: 1,
          format: 'facts',
          rev: '',
          at: now - 20 * HOUR,
          editor: '',
          body: { name: 'Victor Lane', username: 'victor88' },
          files: [{ name: 'picture.png', type: 'image/png', bytes: 481, kept: true }],
        },
      ],
    }),
    rec({
      id: '01RPSITE04',
      kind: 'publisher',
      category: 'copyright',
      title: '免费教材下载',
      url: '/p/free-textbooks/',
      space: { id: '01SPBOOKS1', name: '' },
      state: 'closed',
      held: true,
      created: now - 9 * DAY,
      owners: [ZHOU],
      entries: [
        { user: ADA, category: 'copyright', text: 'Whole scanned textbooks from our press.', at: now - 9 * DAY },
      ],
      copies: [
        {
          n: 1,
          format: 'facts',
          rev: '',
          at: now - 9 * DAY,
          editor: '',
          body: { name: '免费教材下载', url: '/p/free-textbooks/', owners: [ZHOU] },
          files: [],
        },
      ],
      outcome: closed(now - 8 * DAY, ['unpublish_space'], '页面提供未经授权的教材扫描件，已下线。'),
    }),
    rec({
      id: '01RPSITE05',
      kind: 'public_page',
      category: 'hate',
      title: 'A short history of a word',
      url: '/p/linguistics/history-of-a-word',
      space: { id: '01SPLINGU1', name: '' },
      page: '01PGLINGU1',
      state: 'closed',
      created: now - 15 * DAY,
      owners: [GRACE],
      entries: [{ user: VICTOR, category: 'hate', text: 'Offensive title.', at: now - 15 * DAY }],
      copies: [
        {
          n: 1,
          format: 'html',
          rev: 'r1',
          at: now - 15 * DAY,
          editor: '',
          body: publicPageCopy('en-US', 'Linguistics', 'A short history of a word', [
            'How a slur changed its meaning between 1850 and 1950, with sources.',
          ]),
          files: [],
        },
      ],
      outcome: closed(now - 14 * DAY, [], ''),
    }),
    rec({
      id: '01RPSITE06',
      kind: 'person',
      category: 'privacy',
      title: '周屿',
      person: ZHOU,
      state: 'closed',
      created: now - 30 * DAY,
      entries: [
        { user: VICTOR, category: 'privacy', text: 'Pretends to be a teacher at our school.', at: now - 30 * DAY },
      ],
      copies: [
        {
          n: 1,
          format: 'facts',
          rev: '',
          at: now - 30 * DAY,
          editor: '',
          body: { name: '周屿', username: 'zhouyu' },
          files: [],
        },
      ],
      outcome: {
        ...closed(now - 29 * DAY, ['clear_profile'], 'The name of another person was used.')!,
        overturned: { at: now - 27 * DAY, note: '经核实，姓名为本人真实姓名。' },
      },
    }),
  )
}

// Demo reports for one organization's administrators.
export function seedOrgReports(items: ReportRec[], tenant: { id: string; name: string }, now: number) {
  const org = { to: 'organisation' as const, tenant: tenant.id, organization: tenant }
  const space = { id: '01SPSALES1', name: 'Sales playbook' }
  items.push(
    rec({
      ...org,
      id: `${tenant.id}RP1`,
      kind: 'page',
      category: 'harassment',
      title: 'Meeting notes, December 14',
      space,
      page: '01PGSALES1',
      created: now - 30 * HOUR,
      owners: [GRACE],
      members: [ADA, LIN, VICTOR],
      entries: [
        { user: ADA, category: 'harassment', text: 'The last section mocks a colleague by name.', at: now - 30 * HOUR },
        { user: LIN, category: 'harassment', text: '', at: now - 6 * HOUR },
      ],
      last: now - 6 * HOUR,
      copies: [
        {
          n: 1,
          format: 'markdown',
          rev: 'r1',
          at: now - 30 * HOUR,
          editor: 'Victor Lane',
          body: [
            '# Meeting notes, December 14',
            '',
            '- Renewals are on track',
            '- <img src=x onerror=alert(1)> <script>alert("xss")</script> stays text',
            '',
            '## Who is slowing us down',
            '',
            'Everyone knows it is the person who never answers the phone.',
            'AVeryLongWordWithoutAnySpacesToProveTheTextWrapsInsideItsBoxAndNeverPushesThePageSidewaysOnAPhone_0123456789_0123456789',
          ].join('\n'),
          files: [],
        },
      ],
    }),
    rec({
      ...org,
      id: `${tenant.id}RP2`,
      kind: 'space',
      category: 'spam',
      title: '限时返利群',
      space: { id: '01SPREBAT1', name: '限时返利群' },
      created: now - 4 * DAY,
      owners: [VICTOR],
      members: [ADA, ZHOU],
      entries: [{ user: ZHOU, category: 'spam', text: '把全组织的人都加进来发广告。', at: now - 4 * DAY }],
      copies: [
        {
          n: 1,
          format: 'facts',
          rev: '',
          at: now - 4 * DAY,
          editor: '',
          body: { name: '限时返利群', icon: 'gift', owners: [VICTOR] },
          files: [],
        },
      ],
    }),
    rec({
      ...org,
      id: `${tenant.id}RP3`,
      kind: 'person',
      category: 'other',
      title: 'Victor Lane',
      person: VICTOR,
      state: 'closed',
      created: now - 12 * DAY,
      entries: [
        { user: GRACE, category: 'other', text: 'Shares an account with someone outside.', at: now - 12 * DAY },
      ],
      copies: [
        {
          n: 1,
          format: 'facts',
          rev: '',
          at: now - 12 * DAY,
          editor: '',
          body: { name: 'Victor Lane', username: 'victor88' },
          files: [],
        },
      ],
      outcome: closed(now - 11 * DAY, ['warn'], 'An account is for one person. Please change your password.'),
    }),
  )
}
