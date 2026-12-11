// In-app feedback (docs/api.md, "Feedback"): what people sent to an organisation's administrators or to the site's, and
// the screenshots uploaded and not taken yet. The demo has a few of each, so the administration's list and detail have
// something to show, among them text that looks like HTML, which every page must show as plain text.

import type { FeedbackDetail } from '../../types.ts'
import { HOME_ID } from '../places.ts'

// A feedback as the server keeps it: the detail, and what the list and the access rules read (the organisation it was
// sent to, null for the site's; the sender's id).
export interface FeedbackRec extends FeedbackDetail {
  tenant: string | null
  senderId: string
  shot: 'png' | 'jpeg' | null
  // The bytes of a screenshot sent in the fixture; a demo one has none and shows DEMO_SHOT.
  shotBytes?: Uint8Array
}
export interface FeedbackUploadRec {
  id: string
  owner: string
  type: 'image/png' | 'image/jpeg'
  bytes: Uint8Array
}
export interface FeedbackStore {
  items: FeedbackRec[]
  uploads: FeedbackUploadRec[]
}

export const createFeedback = (): FeedbackStore => ({ items: [], uploads: [] })

// The picture a demo screenshot is: a small page-shaped PNG (the mock keeps no real screenshots).
export const DEMO_SHOT = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAPAAAACWCAIAAABvmpKCAAABqElEQVR42u3bsQ2AMAwAwQzGJJ6OqTIAFQUlEiBRMAB1wIlO+gnsK+0yxSwNUzECAS0BLQEtAS2gJaAloCWgJaAFtAS0BLQEtAS0gJaAlpKBPq9b6i6gBbQEtAS0BLSABlpAS0BLQEtAC2igBbQEtAS0BLSABlpAS0BLQEtAC2gJaGkU0HU59G9AAw000EADDbSABlpAAw000EADDTTQQAMtoIEW0EADDTTQQAMNNNBAC2igBTTQQAMNNNBAAw000ALaT6EEtICWgJaAloCWgBbQEtAS0BLQUiPQ67ZL74AW0EALaKAFNNACWkADLaCBFtBAC2igBbSABlpAAy2gXdvJtZ0EtAS0BLSABlpAS0BLQEtAC2jTEdAS0FJK0DWir6wfaKAFNNACGmgBDTTQQAtooAU00AIaaAENNNBAC2igBTTQAhpoAQ000EALaKAFNNACGmgBDTTQQAtooAU00AIaaAENNNBAC2igBTTQAhpoAQ000EALaKAFNNDKA1oCWgJaAlpAS0BLQEtAS0ALaAloCWgJaAloAS0BLaUALfUe0AJaAlr6oAcHJxywLa28JQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

const LONG_TEXT = [
  'The page list is slow to open after I have been away from the tab for a while. I have about 4,000 pages in this space and the first click on a folder takes several seconds.',
  '',
  'Steps:',
  '1. Open the space and leave the tab alone for ten minutes.',
  '2. Come back and click any folder in the sidebar.',
  '3. Wait.',
  '',
  'It is fine the second time. I would expect the first click to be as quick as the second.',
  ...Array.from(
    { length: 6 },
    (_, i) => `Extra line ${i + 1} to make this text long enough to scroll inside the detail view.`,
  ),
  'AVeryLongWordWithoutAnySpacesToProveTheTextWrapsInsideItsBoxAndNeverPushesThePageSidewaysOnAPhone_0123456789_0123456789_0123456789',
].join('\n')

// One feedback of the demo.
function rec(f: Partial<FeedbackRec> & Pick<FeedbackRec, 'id' | 'to' | 'kind' | 'text' | 'created'>): FeedbackRec {
  const from = f.from ?? { id: 'user-demo', username: 'ada', name: 'Ada Lovelace' }
  return {
    state: 'open',
    excerpt: [...f.text].slice(0, 200).join(''),
    page: '/s/default/recent',
    from,
    hasScreenshot: f.shot != null,
    replied: false,
    diagnostics: null,
    reply: '',
    closed: null,
    screenshot: null,
    tenant: null,
    senderId: from.id,
    shot: null,
    ...f,
  }
}

// Demo feedback for the site's administrators.
export function seedSiteFeedback(items: FeedbackRec[]) {
  const ada = { id: 'user-ada', username: 'ada', name: 'Ada Lovelace' }
  const grace = { id: 'user-grace', username: 'grace', name: 'Grace Hopper' }
  items.push(
    rec({
      id: '01FBSITE01',
      to: 'site',
      kind: 'problem',
      text: LONG_TEXT,
      created: '2026-12-09T18:20:00Z',
      from: ada,
      page: '/s/default/f/Projects',
      shot: 'png',
      screenshot: '/api/admin/feedback/01FBSITE01/screenshot',
      diagnostics: {
        version: '0.9.4',
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
        screen: '1512x982',
        language: 'en-US',
      },
    }),
    rec({
      id: '01FBSITE02',
      to: 'site',
      kind: 'idea',
      text: 'It would be lovely to pin a page to the top of its folder.',
      created: '2026-12-08T09:05:00Z',
      from: grace,
      page: '/s/default/p/01FX000001',
    }),
    rec({
      id: '01FBSITE03',
      to: 'site',
      kind: 'question',
      text: '<img src=x onerror=alert(1)> <script>alert("xss")</script> **not bold** [not a link](https://example.com)',
      created: '2026-12-07T14:41:00Z',
      from: ada,
      page: '/settings',
    }),
    rec({
      id: '01FBSITE04',
      to: 'site',
      kind: 'problem',
      text: 'Export to PDF drops the last page of long notes.',
      created: '2026-12-02T11:00:00Z',
      from: grace,
      state: 'closed',
      replied: true,
      reply:
        'Thank you. Fixed in 0.9.4: update the app and export again.\nIf it still happens, send us the note’s size.',
      closed: { at: '2026-12-03T08:30:00Z', by: { id: '01FXADMIN1', username: 'admin', name: '管理员' } },
    }),
    rec({
      id: '01FBSITE05',
      to: 'site',
      kind: 'idea',
      text: 'A dark theme for the published pages.',
      created: '2026-11-28T16:00:00Z',
      from: ada,
      state: 'closed',
      closed: { at: '2026-11-29T10:00:00Z', by: { id: '01FXADMIN1', username: 'admin', name: '管理员' } },
    }),
  )
}

// Demo feedback for one organisation's administrators.
export function seedOrgFeedback(items: FeedbackRec[], tenant: string) {
  if (tenant === HOME_ID) return
  const people = [
    { id: 'user-ada', username: 'ada', name: 'Ada Lovelace' },
    { id: 'user-grace', username: 'grace', name: 'Grace Hopper' },
  ]
  items.push(
    rec({
      id: `${tenant}FB1`,
      to: 'organisation',
      tenant,
      kind: 'problem',
      text: 'I cannot open the handbook space since this morning. It says I have no permission, but I was a member yesterday.',
      created: '2026-12-10T08:12:00Z',
      from: people[0],
      page: '/s/01FSHARE1/recent',
    }),
    rec({
      id: `${tenant}FB2`,
      to: 'organisation',
      tenant,
      kind: 'idea',
      text: 'Could new people get a short welcome page when they join?',
      created: '2026-12-06T13:30:00Z',
      from: people[1],
      shot: 'png',
      screenshot: `/api/admin/feedback/${tenant}FB2/screenshot`,
    }),
    rec({
      id: `${tenant}FB3`,
      to: 'organisation',
      tenant,
      kind: 'question',
      text: 'Who can see my drafts?',
      created: '2026-12-01T10:00:00Z',
      from: people[0],
      state: 'closed',
      replied: true,
      reply: 'Only you. Drafts stay private until you save the page.',
      closed: { at: '2026-12-01T12:00:00Z', by: { id: '01FXADMIN1', username: 'admin', name: '管理员' } },
    }),
  )
}
