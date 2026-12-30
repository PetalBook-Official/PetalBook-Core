// The notification center and the person's own preferences. A notification is a record a test puts in the data
// (`addNotification`); nothing in the fixtures makes one by itself.

import type { NotificationItem } from '../../types.ts'
import { Refusal, type Ctx, type Route } from '../kit.ts'
import { announcementItems, barsOf, markRead } from './announcements.ts'

// What is listed: the records, and the announcements that apply, which are derived from their own.
const all = (c: Ctx) => [...c.data.area.notifications, ...announcementItems(c)]
const unread = (items: NotificationItem[]) => Math.min(100, items.filter((i) => !i.read).length)

export const notifyRoutes: Route[] = [
  [
    'GET',
    '/api/notifications',
    (c) => {
      const listed = all(c)
      const kind = c.query.get('kind') ?? ''
      const unreadOnly = c.query.get('unread') === '1'
      const limit = Number(c.query.get('limit')) || 20
      const cursor = c.query.get('cursor') ?? ''
      const matching = listed.filter((i) => (kind === '' || i.kind === kind) && (!unreadOnly || !i.read))
      // A problem is a state that holds now, not an event: it is listed on the first page only, before the events.
      // (An announcement is derived too, but has a time: it stands among the events by it.)
      const state = (i: NotificationItem) => i.derived === true && i.at === null
      const derived = cursor === '' ? matching.filter(state) : []
      const place = (i: NotificationItem) =>
        i.kind === 'announcement' ? `${Date.parse(i.at!).toString(16).padStart(12, '0')}${i.ref}` : i.id
      const events = matching
        .filter((i) => !state(i))
        .sort((a, b) => (place(a) < place(b) ? 1 : -1))
        .filter((i) => cursor === '' || place(i) < cursor)
      const page = events.slice(0, limit)
      return {
        items: [...derived, ...page].map((i) => structuredClone(i)),
        next: events.length > limit ? place(page[page.length - 1]) : '',
        unread: unread(listed),
      }
    },
  ],
  [
    'GET',
    '/api/notifications/unread',
    (c) => {
      const bars = barsOf(c)
      return { count: unread(all(c)), ...(bars.length ? { bars } : {}) }
    },
  ],
  [
    'GET',
    '/api/notifications/:id',
    (c) => {
      const found = all(c).find((i) => i.id === c.params.id)
      if (!found) throw new Refusal(404, 'not_found', 'There is no such notification.')
      return structuredClone(found)
    },
  ],
  [
    'POST',
    '/api/notifications/read',
    (c) => {
      const ids = c.body.ids as string[]
      for (const i of c.data.area.notifications) if (ids.includes(i.id)) i.read = true
      for (const id of ids) if (id.startsWith('announcement:')) markRead(c, id.slice('announcement:'.length))
      return { unread: unread(all(c)) }
    },
  ],
  [
    'POST',
    '/api/notifications/read-all',
    (c) => {
      for (const i of c.data.area.notifications) if (!c.body.kind || i.kind === c.body.kind) i.read = true
      if (!c.body.kind || c.body.kind === 'announcement') for (const i of announcementItems(c)) markRead(c, i.ref)
      return { unread: unread(all(c)) }
    },
  ],

  // the person's own preferences: kept for a person who has a personal space (accounts mode)
  [
    'GET',
    '/api/prefs',
    (c) =>
      c.data.auth.mode === 'accounts'
        ? { personal: true, prefs: { ...c.data.area.prefs } }
        : { personal: false, prefs: {} },
  ],
  [
    'PATCH',
    '/api/prefs',
    (c) => {
      if (c.data.auth.mode !== 'accounts') return { personal: false }
      for (const [k, v] of Object.entries(c.body.set as Record<string, unknown>)) {
        if (v === null) delete c.data.area.prefs[k]
        else c.data.area.prefs[k] = v
      }
      return { personal: true }
    },
  ],
]
