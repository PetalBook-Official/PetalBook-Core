// What stays in this device's storage when a person signs out (docs/design/apps.md §7.2): the text that no server has,
// whoever typed it, the answers that are asked once, and what is the device's and nobody's. All else goes, here and for every shell, which can leave the
// storage as it is.
//
// Nothing goes before the sign-out is certain. That one was begun is noted before it is asked for, and the note stays until
// somebody signs in: a window that was closed or killed in between leaves the rest to the next start, and any window that
// learns that nobody is signed in, or writes a copy of the server's text as its editor goes, clears it away as well. A
// session that ended by itself is no sign-out, and takes nothing away until somebody else signs in.

import { clearDraftIf, DRAFT_MAX_AGE_MS, onDraftChange } from '@/editor/draftStore'
import { pruneLetGo } from '@/editor/letGo'
import { isRestored, lastingStorage, whenRestored } from './lastingStorage'
import { viewAsId } from './viewAs'

/** Text that no server has, as docs/design/apps.md lists it for the shells. `*`: a number of a later format may follow. */
export const TEXT_KEYS = [
  'pb.draft*',
  'pb.source.',
  'pb.capture.',
  'pb.note-sent.',
  'pb.template-draft.',
  'pb.todo-out.',
  'pb.shared.',
] as const

// The id of who is signing out; '' once they have.
const LEAVING = 'pb.signing-out'
// The id of who signed in last, for the next one: after a session that ended by itself all of theirs is still here.
const LAST_IN = 'pb.last-in'
// Who the use without an account is: no person who comes after another.
const NOBODYS = 'local'

/** What belongs to the device: the state of its storage, and choices that say nothing of a person's content. Whole keys. */
export const DEVICE_KEYS: readonly string[] = [
  ...['pb.changes', 'pb.signedIn', LEAVING, LAST_IN],
  // (`pb.lang.of` says whose choice the language is, or the next person would get it for their own.)
  ...['pb.lang', 'pb.lang.default', 'pb.lang.of', 'pb.palette', 'theme'],
  ...['pb.page.width', 'pb.peek.width', 'pb.split.ratio', 'pb.sidebar.desktop', 'pb.sidebar.tablet'],
  ...['pb.admin.chartsAsTable', 'pb.backlinks', 'pb.bar.swipe', 'pb.editor.mode', 'pb.favorites.open'],
  ...[
    'pb.files.details',
    'pb.files.mixed',
    'pb.help',
    'pb.home.variety',
    'pb.linkIcons',
    'pb.peek.click',
    'pb.storage.pageDays',
  ],
  ...['pb.update.later', 'pb.update.news', 'pb.update.seen', 'pb.upload.original'],
  // Whose the browser's push subscription is: the browser keeps that through a sign-out until it is ended.
  'pb.push.owner',
  // What this device's system did with the last notice (lib/browserNotify).
  'pb.notify.system',
  // A hash of the address that signed in last (lib/lastAccount), for the page a sign-out leads to.
  'petalbook.signinWay',
]

/**
 * Answers that are asked once, by the person's id: what was asked here is never asked again, whoever signs out meanwhile
 * (docs/design/apps.md §6.8). They hold an id and a mark. So do two of notifications (lib/pushSubscription): that the
 * browser's question was put to them, and that they turned notifications off for this browser.
 */
export const ASKED_ONCE_KEYS: readonly string[] = ['pb.keep-asked.', 'pb.onboarding.', 'pb.push.off.', 'pb.push.asked.']
export const isAskedOnce = (key: string): boolean => ASKED_ONCE_KEYS.some((k) => key.startsWith(k))

/**
 * Which text was deleted at a sign-out, by its page: another window that still shows it asks here before it writes it once
 * more (editor/letGo). It holds no text, and goes by its age.
 */
export const LET_GO_KEYS = 'pb.letgo.'

const DRAFTS = /^pb\.draft\d*\./
export const isText = (key: string): boolean =>
  DRAFTS.test(key) || TEXT_KEYS.some((k) => !k.endsWith('*') && key.startsWith(k))

// A copy of a page's text that the server confirmed; one that does not read may be all there is of a text.
function isOnServer(key: string, raw: string | null): boolean {
  if (!DRAFTS.test(key)) return false
  try {
    return typeof (JSON.parse(raw ?? '') as { confirmed?: unknown } | null)?.confirmed === 'string'
  } catch {
    return false
  }
}
/** Whether this entry stays when nobody is signed in any more. Other keys than the app's own are not its to remove. */
export const staysHere = (key: string, raw: string | null): boolean =>
  isText(key)
    ? !isOnServer(key, raw)
    : isAskedOnce(key) || DEVICE_KEYS.includes(key) || key.startsWith(LET_GO_KEYS) || !/^(pb|petalbook)\./.test(key)

function noted(key = LEAVING): string | null {
  if (viewAsId() !== null) return null
  try {
    return lastingStorage()?.getItem(key) ?? null
  } catch {
    return null
  }
}
function note(who: string | null, key = LEAVING): void {
  if (viewAsId() !== null) return
  try {
    if (who === null) lastingStorage()?.removeItem(key)
    else lastingStorage()?.setItem(key, who)
  } catch {
    // No room: a window that is killed now leaves its copies until the next sign-out.
  }
}

// Whether this window knows that nobody is signed in.
let over = false

/** Whether a sign-out was begun, and nobody has signed in since. */
export const isLeaving = (): boolean => noted() !== null
/** `who` is about to be signed out. */
export const signingOut = (who: string): void => note(who)
/** They were not: they go on, with all that is here. */
export function stayedIn(who: string): void {
  if (noted() === who) note(null)
}
/** They are. */
export function signedOutHere(): void {
  note('')
  note(null, LAST_IN)
  nobodyIsIn()
}
/** Nobody is signed in, as the server or the device says. Clears what is left, if that is so by a sign-out. */
export function nobodyIsIn(): void {
  if (noted() === null) return
  over = true
  clearLeft()
  // What the storage had lost and gets back is cleared then.
  if (!isRestored()) void whenRestored().then(() => over && noted() !== null && clearLeft())
}
/** `who` is signed in, as the server says. */
export function somebodyIsIn(who: string): void {
  const before = noted()
  const last = noted(LAST_IN)
  over = false
  // The sign-out that was begun did not happen if it is the same person: they go on.
  if (before !== null && before !== who) clearLeft()
  // Nobody signed out: what the last one set and did not send waits for them, as their texts do.
  if (who === NOBODYS) return void (before !== null && note(null))
  if (before === null && last !== null && last !== who) clearLeft((key) => key.startsWith(UNSENT_PREFS))
  if (before !== null) note(null)
  if (last !== who) note(who, LAST_IN)
}

const UNSENT_PREFS = 'pb.prefs.unsent/'
function clearLeft(waits: (key: string) => boolean = () => false): void {
  try {
    const storage = lastingStorage()
    if (!storage) return
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '')
    const doomed = keys.filter((key) => key !== '' && !waits(key) && !staysHere(key, storage.getItem(key)))
    // What was copied from the person's file of preferences is theirs, whatever it is (lib/syncedPrefs).
    const copied = prefsCopied(storage.getItem('pb.prefs.mirror')).filter(
      (k) => !isText(k) && !isAskedOnce(k) && !STATE.includes(k),
    )
    for (const key of new Set([...copied, ...doomed])) storage.removeItem(key)
    pruneLetGo(storage, Date.now(), DRAFT_MAX_AGE_MS)
  } catch {
    // The next start tries again.
  }
}
const STATE = ['pb.changes', 'pb.signedIn', LEAVING, LAST_IN]
function prefsCopied(mirror: string | null): string[] {
  try {
    const { keys } = JSON.parse(mirror ?? '{}') as { keys?: unknown }
    return Array.isArray(keys) ? keys.map(String) : []
  } catch {
    return []
  }
}

// An editor stores its text as it goes, which is after the sign-out: what the server has of it does not stay.
onDraftChange((ref, what) => {
  if (what === null || what === 'reached' || what.confirmed === undefined || noted() === null) return
  if (over || !lastingStorage()?.getItem('pb.signedIn')) clearDraftIf(ref, what.token)
})
