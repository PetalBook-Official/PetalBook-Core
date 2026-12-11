// The drop area (docs/api.md, "Drop area"): each person's own items, with a file's bytes. A demo person has a few items
// of every kind, including text that looks like HTML and a name that is long, so the list shows them as plain text.

import type { DropExpiryDays, DropItem } from '../../types.ts'

// An item as the server keeps it: what a list shows, a file's bytes, and when it was made in milliseconds (the order).
export interface DropRec extends Omit<DropItem, 'expires' | 'created'> {
  created: number
  expiresAt: number | null
  // When the item's days began: the time it was made, or the time it was unpinned (never before the first). Not in the API.
  fresh?: number
  bytesData?: Uint8Array
}

export interface DropPerson {
  items: DropRec[]
  expiryDays: DropExpiryDays
}
export interface DropStore {
  byUser: Record<string, DropPerson>
}

export const createDrop = (): DropStore => ({ byUser: {} })

export const personOf = (s: DropStore, user: string): DropPerson => (s.byUser[user] ??= { items: [], expiryDays: 7 })

// A 4 x 4 PNG the demo pictures are.
export const DEMO_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP8z8Dwn4EIAAA7ngH+sOaY2gAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

const HOUR = 3_600_000
const DAY = 24 * HOUR

// The demo's items, for the person who is signed in: a pinned link, a text, a long text, a picture and a file.
export function seedDrop(s: DropStore, user: string, now: number) {
  const p = personOf(s, user)
  const at = (n: number) => now - n * HOUR
  const exp = (n: number) => at(n) + 7 * DAY
  const make = (
    id: string,
    hoursAgo: number,
    rec: Omit<DropRec, 'id' | 'created' | 'expiresAt' | 'pinned'>,
    pinned = false,
  ) => p.items.push({ ...rec, id, pinned, created: at(hoursAgo), expiresAt: pinned ? null : exp(hoursAgo) })
  make(
    '01FDROP001',
    2,
    { kind: 'link', url: 'https://example.org/trip?day=3', title: 'Train times for Saturday', bytes: 48 },
    true,
  )
  make('01FDROP002', 1, { kind: 'text', text: 'Wifi at the studio: crocus-77 (the <b>lower</b> case one)', bytes: 56 })
  make('01FDROP003', 3, {
    kind: 'text',
    text: Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of a long note that was pasted from the laptop.`).join(
      '\n',
    ),
    bytes: 800,
  })
  make('01FDROP004', 5, {
    kind: 'file',
    name: 'screenshot of the form.png',
    type: 'image/png',
    bytes: DEMO_PNG.length,
    bytesData: DEMO_PNG,
  })
  make('01FDROP005', 26, {
    kind: 'file',
    name: 'a-file-with-a-very-long-name-that-has-to-wrap-on-a-phone-without-pushing-the-page-sideways-2026-final-v3.pdf',
    type: 'application/pdf',
    bytes: 2_411_724,
  })
}
