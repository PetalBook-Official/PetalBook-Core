import { expect, it } from 'vitest'
import doc from '../../../docs/design/apps.md?raw'
import { DRAFT_KEYS } from '@/editor/draftStore'
import { OLD_PREFIX, RAW_PREFIX } from '@/source/rawSources'
import { captureKey } from './capture'
import { TEMPLATE_KEYS } from './templateDrafts'
import { TODO_KEYS } from './todoOutbox'

// The shells keep exactly the text that no server has when somebody signs out with "keep". They go by the list in
// docs/design/apps.md, "Text that no server has"; what is not on it is deleted. So every key the code uses is either on
// that list or named here, as one without such text.

const NO_TEXT = [
  // Of the storage itself, of windows and of who is there.
  ...[
    'pb.changes',
    'pb.saved.',
    'pb.lock.',
    'pb.letgo.',
    'pb.signedIn',
    'pb.server-draft.',
    'pb.device-side.',
    'pb.since.',
  ],
  // Names of a database, a channel, or of the session's storage.
  ...['pb.answers', 'pb.copies', 'pb.link', 'pb.link.page', 'pb.admin.return'],
  // Choices, places and what was seen.
  ...['pb.admin.chartsAsTable', 'pb.admin.lists', 'pb.admin.recentScopes.', 'pb.backlinks', 'pb.bar.swipe'],
  ...['pb.device-conflicts.', 'pb.editor.mode', 'pb.favorites.open', 'pb.files.', 'pb.files.details', 'pb.files.mixed'],
  ...['pb.folders.open.', 'pb.home.variety', 'pb.home.visit.', 'pb.home.wrote.', 'pb.icons.recent', 'pb.keep-asked.'],
  ...['pb.lang', 'pb.lang.default', 'pb.lang.of', 'pb.move-to.', 'pb.notify.browser', 'pb.notify.details'],
  ...['pb.onboarding', 'pb.onboarding.', 'pb.page.width', 'pb.palette', 'pb.peek.click', 'pb.peek.width'],
  ...['pb.prefs.mirror', 'pb.prefs.unsent', 'pb.settingsNotice.', 'pb.sidebar.desktop', 'pb.sidebar.tablet'],
  ...['pb.space', 'pb.space.org', 'pb.split.ratio', 'pb.storageNotice.', 'pb.table.', 'pb.todos.email'],
  ...['pb.update', 'pb.update.later', 'pb.update.news', 'pb.update.place', 'pb.update.seen', 'pb.upload.original'],
  ...['pb.view.', 'pb.viewid.', 'pb.storage.pageDays'],
]

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.*', '!../testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const listed = () => {
  const from = doc.split('**Text that no server has**')
  expect(from).toHaveLength(2)
  return [...from[1].split('\n\n')[1].matchAll(/^\| `(pb\.[^`]+)`/gm)].map((m) => m[1])
}
const isText = (key: string) =>
  listed().some((k) =>
    k.endsWith('*') ? new RegExp(`^${k.slice(0, -1).replace('.', '\\.')}\\d*\\.`).test(key) : key.startsWith(k),
  )

const used = () =>
  new Set(
    Object.values(sources).flatMap((text) => [...text.matchAll(/['"`](pb\.[A-Za-z0-9.-]+)/g)].map(([, key]) => key)),
  )

it('the list for the shells has every key that holds text no server has', () => {
  const texts = [DRAFT_KEYS, RAW_PREFIX, OLD_PREFIX, captureKey('A', 'S'), TEMPLATE_KEYS, TODO_KEYS]
  expect(texts.filter((k) => !isText(k))).toEqual([])
  expect(listed()).toEqual([
    'pb.draft*',
    'pb.source.',
    'pb.capture.',
    'pb.note-sent.',
    'pb.template-draft.',
    'pb.todo-out.',
  ])
})

it('every key is on the list for the shells, or is known to hold no such text', () => {
  const keys = [...used()]
  expect(keys.length).toBeGreaterThan(40)
  expect(keys.filter((k) => !isText(k) && !NO_TEXT.includes(k))).toEqual([])
  expect(NO_TEXT.filter((k) => isText(k) || !keys.includes(k))).toEqual([])
})
