import { expect, it } from 'vitest'
import doc from '../../../docs/design/apps.md?raw'
import { DRAFT_KEYS } from '@/editor/draftStore'
import { OLD_PREFIX, RAW_PREFIX } from '@/source/rawSources'
import { captureKey } from './capture'
import { SHARED_KEY } from './sharedSaver'
import { ASKED_ONCE_KEYS, DEVICE_KEYS, isText, LET_GO_KEYS, staysHere, TEXT_KEYS } from './leftBehind'
import { TEMPLATE_KEYS } from './templateDrafts'
import { TODO_KEYS } from './todoOutbox'

// At a sign-out exactly the text that no server has stays on the device, with what is the device's own (lib/leftBehind).
// The page clears the rest itself; a shell that does so as well goes by the list in docs/design/apps.md, "Text that no
// server has". So every key the code uses is such a text, an answer that is asked once, the device's, or named here as one that goes with the person.

const PERSONS = [
  // Of the pages, windows and changes.
  ...[
    'pb.saved.',
    'pb.lock.',
    'pb.server-draft.',
    'pb.device-side.',
    'pb.since.',
    'pb.device-conflicts.',
    'pb.guest-texts.',
  ],
  // Preferences that are the person's, places, names and what was seen.
  ...[
    'pb.admin.recentScopes.',
    'pb.files.',
    'pb.folders.open.',
    'pb.home.visit.',
    'pb.home.wrote.',
    'pb.icons.recent',
    'pb.known.',
    'pb.links',
  ],
  ...['pb.move-to.', 'pb.notify.app', 'pb.notify.browser', 'pb.notify.details', 'pb.opened.rule', 'pb.share-to.'],
  ...['pb.ownMoves.', 'pb.spaceRows'],
  ...['pb.prefs.mirror', 'pb.prefs.unsent', 'pb.settingsNotice.', 'pb.space', 'pb.space.org', 'pb.storageNotice.'],
  ...['pb.table.', 'pb.todos.email', 'pb.view.', 'pb.viewid.', 'pb.${kind}-seen.', 'petalbook.lastAccount'],
]
// Names of a database, a channel, or of the session's storage: none of them is in the storage this is about.
const ELSEWHERE = [
  ...[
    'pb.answers',
    // The note of the push subscription's owner for the service worker, and the lock of its tabs.
    'pb.push',
    'pb.opened',
    'pb.copies',
    'pb.link',
    'pb.link.page',
    'pb.admin.lists',
    'pb.admin.return',
    'pb.update',
  ],
  ...['pb.update.place', 'petalbook.signinMethod', 'petalbook.staleChunkReload', 'petalbook.viewAs'],
  'petalbook.viewAs.back',
]

// The theme has a name without a prefix, and the notes of a sign-out and of who was in last are lib/leftBehind's own.
const OWN = ['theme', 'pb.signing-out', 'pb.last-in']

const sources = import.meta.glob<string>(
  ['../**/*.{ts,tsx}', '!../**/*.test.*', '!../testing/**', '!./leftBehind.ts'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
)
const listed = () => {
  const from = doc.split('**Text that no server has**')
  expect(from).toHaveLength(2)
  return [...from[1].split('\n\n')[1].matchAll(/^\| `(pb\.[^`]+)`/gm)].map((m) => m[1])
}
const used = () =>
  new Set(
    Object.values(sources).flatMap((text) =>
      [...text.matchAll(/['"`]((?:pb|petalbook)\.(?:\$\{\w+\})?[A-Za-z0-9.-]+)/g)].map(([, key]) => key),
    ),
  )

it('the list for the shells has every key that holds text no server has', () => {
  const texts = [DRAFT_KEYS, RAW_PREFIX, OLD_PREFIX, captureKey('A', 'S'), TEMPLATE_KEYS, TODO_KEYS, SHARED_KEY]
  expect(texts.filter((k) => !isText(k))).toEqual([])
  expect(listed()).toEqual([...TEXT_KEYS])
})

it('the second list for the shells has the answers that are asked once', () => {
  const from = doc.split('**Answers that are asked once**')
  expect(from).toHaveLength(2)
  expect([...from[1].split('\n\n')[1].matchAll(/^ {2}- `(pb\.[^`]+)`/gm)].map((m) => m[1])).toEqual(ASKED_ONCE_KEYS)
})

it('every key is a text no server has, the device’s, or known to go with the person', () => {
  const keys = [...used()]
  expect(keys.length).toBeGreaterThan(40)
  const known = [...PERSONS, ...ELSEWHERE, ...DEVICE_KEYS, ...ASKED_ONCE_KEYS, LET_GO_KEYS]
  expect(keys.filter((k) => !isText(k) && !known.includes(k))).toEqual([])
  // And each is one of these alone, and in use.
  expect(known.filter((k, i) => isText(k) || known.indexOf(k) !== i || !(keys.includes(k) || OWN.includes(k)))).toEqual(
    [],
  )
  expect(PERSONS.filter((k) => staysHere(k, 'x'))).toEqual([])
})
