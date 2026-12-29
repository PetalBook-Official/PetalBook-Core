import { useNavigate } from 'react-router'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, isSignedOut, settleSignOut } from '@/api/client'
import { applySession } from '@/api/hooks'
import type { Why } from '@/editor/draftSender'
import { draftSent, noteSent } from '@/editor/draftSent'
import { keepHere, losesText, onceSavesHadTheirTime, onScreenAlone } from '@/editor/leaveRule'
import { draftRef } from '@/editor/draftStore'
import { discardOpen, flushAllSaves, unsavedEditors } from '@/editor/saveController'
import { deleteTexts, nameOfText, sameText, textsStay, unsentOf, type UnsentText } from '@/editor/unsentOf'
import { signOutTo } from '@/lib/auth'
import { notesSaved } from '@/lib/capture'
import { didNotLeave, mayLeave, withoutAsking } from '@/lib/leaving'
import { actingPersonId } from '@/lib/currentPerson'
import { keepMadeFor } from '@/lib/currentTenant'
import { signedOutHere, signingOut, stayedIn } from '@/lib/leftBehind'
import { holdSharing, listFor } from '@/lib/sharedBox'
import { copiedPage, deviceCopies, readCopies, sendCopy } from '@/lib/deviceCopies'
import {
  exportsAtSignOut,
  keepsAtSignOut,
  keepsSpaces,
  receivesShared,
  signsOutByShell,
  stopSignOut,
  stopsSignOut,
  type LeaveChanges,
} from '@/lib/shell'
import { syncedPrefs } from '@/lib/syncedPrefs'
import { viewAsId } from '@/lib/viewAs'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { shownName, whyHeld } from '@/components/device/reasons'
import { knownPages } from '@/components/editor/PageHead'
import { appClients } from '@/lib/tenantClient'
import { BESIDE, NAMED, signOutAsk } from './signOutAsk'

export interface SignOutOptions {
  // Aborted when the dialog it was begun in is gone, which takes back what is asked; what comes after the answer goes on.
  signal?: AbortSignal
  // The session is held at a page of its own (terms, a passkey): it can be ended, and nothing else.
  held?: boolean
  // The sign-in page to go to, when it is not the plain one.
  to?: string
  // Shows why it failed, in place of a message.
  onError?: (message: string) => void
}

const within = (ms: number, ...work: (Promise<unknown> | undefined)[]) =>
  Promise.race([...work, new Promise((r) => setTimeout(r, ms))]).catch(() => undefined)

// Whether the server may have done what it was asked: no answer came, or what stands before it says that it is not there.
const isUnheard = (e: unknown) =>
  e instanceof ApiError && (e.status === 0 ? e.lost !== 'notSent' : [502, 503, 504].includes(e.status))

// One at a time: a second press, or another button, does nothing.
let leaving = false

// Signs the person out, and goes to the sign-in page. Every button that does so calls this one. Says whether they are.
export function useSignOut(): (options?: SignOutOptions) => Promise<boolean> {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return (options = {}) => alone(() => signOut(qc, () => void navigate('/login', { replace: true }), options))
}
// The same for what stands above the pages, where nothing navigates: `to` says where it leads.
export function useSignOutTo(): (options: SignOutOptions & { to: string }) => Promise<boolean> {
  const qc = useQueryClient()
  return (options) => alone(() => signOut(qc, () => undefined, options))
}
async function alone(work: () => Promise<boolean>): Promise<boolean> {
  if (leaving) return false
  leaving = true
  // What another app shared is not saved meanwhile.
  const release = holdSharing()
  try {
    return await work()
  } finally {
    release()
    signOutAsk.close()
    leaving = false
  }
}

// An app may still be sending, for as long as the network takes. Stopped, it signs nobody out, or it is too late for that.
// `stopped` is for the page, which may not have asked the app yet, and does not ask it again.
function sayLeaving(stopped: AbortController) {
  const stop = () => {
    stopped.abort()
    sayLeaving(stopped)
    stopSignOut()
  }
  signOutAsk.phase({ is: 'leaving', ...(stopsSignOut() ? { stop, stopping: stopped.signal.aborted } : {}) })
}

async function signOut(qc: QueryClient, toLogin: () => void, o: SignOutOptions): Promise<boolean> {
  // The session to end is this person's: the answers and the saving take a while, and another may sign in meanwhile.
  const madeFor = keepMadeFor()
  const who = actingPersonId()
  const same = () => actingPersonId() === who
  // (Without an answer of the server it may have happened: the session will say.)
  let unheard = false
  const stay = () => {
    if (who !== null && !unheard) stayedIn(who)
    didNotLeave()
    return false
  }
  // Asked before anything ends: a refusal leaves the session and the page as they are.
  if (!(await mayLeave(o.signal))) return false
  if (!same()) return stay()
  // (Of these the person has just said that they may go.)
  const agreed = new Map(
    unsavedEditors()
      .filter(losesText)
      .map((c) => [c, c.textMark]),
  )
  // (What waits of what was shared is counted with the rest.)
  if (who !== null && receivesShared()) await within(2000, listFor(who))
  // What is typed goes to the server first, if it will take it within a few seconds.
  await within(4000, Promise.all([flushAllSaves(), notesSaved()]))
  if (!same()) return stay()
  // Neither the server nor this device took it: the page asks, as it does when a save has failed before.
  if (onScreenAlone().some((c) => agreed.get(c) !== c.textMark)) {
    if (!(await onceSavesHadTheirTime(() => mayLeave(o.signal)))) return stay()
    if (!same()) return stay()
  }
  // What it did not take is asked about. (Of a view as a person nothing is on this device.)
  const asks = who !== null && viewAsId() === null
  let settled = asks ? await settleTexts(qc, who, same, o) : NOTHING
  if (!settled || !same()) return stay()
  const stopped = new AbortController()
  const { signal } = stopped
  sayLeaving(stopped)
  // What was set since the last batch goes to the person's file before the session ends.
  if (!o.held) {
    const stop = new Promise((done) => signal.addEventListener('abort', done, { once: true }))
    await within(2000, syncedPrefs()?.flush(), stop)
  }
  if (!same() || signal.aborted) return stay()
  const leave = ({ remove, changes }: Settled) => madeFor(() => api.logout(textsStay(remove), changes))
  let idp: string | null
  if (asks) signingOut(who)
  // The app has said that it has something which no list told of.
  let others = false
  try {
    for (;;) {
      try {
        idp = await leave(settled)
        break
      } catch (e) {
        if (!asks || !(e instanceof ApiError) || !same() || signal.aborted) throw e
        let next: Settled | null
        if (e.unsent && !others) {
          // The person says what becomes of it, or nobody could ever sign out.
          others = true
          next = await settleTexts(qc, who, same, o, others)
        } else if (e.refused === 'canceled' && settled.changes === 'export' && (await allNow(who, others)).length) {
          // The save window was closed: the question is there again.
          next = await settleTexts(qc, who, same, o, others)
        } else if (e.refused === 'failed' && keepsSpaces() && settled.changes !== 'discard') {
          // An app whose engine is broken would never let the person go. Only their answer deletes anything.
          // Everything of theirs, whatever was said of it before: also what was to stay, and what this version cannot read.
          next = (await askToDiscard(o)) ? { remove: textsNow(who, true), changes: 'discard' } : null
        } else throw e
        if (!next || !same()) return stay()
        settled = next
        sayLeaving(stopped)
      }
    }
  } catch (e) {
    unheard = asks && !signsOutByShell() && isUnheard(e)
    stay()
    if (unheard) void settleSignOut()
    // A cancellation is nothing to tell of.
    if (!same() || signal.aborted || (e instanceof ApiError && e.refused === 'canceled')) return false
    const message = e instanceof Error ? e.message : t.auth.failed
    if (o.onError) o.onError(message)
    else toast.error(message)
    return false
  }
  const { remove } = settled
  // Only now, and before the editors go: they write what they have once more.
  if (remove.length > 0) {
    deleteTexts(remove)
    discardOpen((mark) => remove.some((x) => x.mark === mark))
  }
  syncedPrefs()?.reset()
  if (asks) signedOutHere()
  if (o.to) {
    // The app leaves for the sign-in page once the session is gone: this one.
    signOutTo(o.to)
    applySession(qc, null)
    return true
  }
  applySession(qc, null)
  // A SAML identity provider's own logout comes next, and sends the browser back to the sign-in page.
  if (idp) window.location.assign(idp)
  else withoutAsking(toLogin)
  return true
}

// The texts of the person that the server does not have, as the editors have them now. An app that cannot keep texts takes
// those away as well that this version does not read, so there they count.
function textsNow(who: string, unread = !keepsAtSignOut()): UnsentText[] {
  unsavedEditors().forEach(keepHere)
  return unsentOf(who, unread)
}

const beside = (space: string, name: string, raw: string): UnsentText => ({
  kind: 'device',
  id: BESIDE + space,
  ref: '',
  space,
  raw,
  name,
  goes: 'stays',
})

// And the changes in spaces an app keeps here: these go with the sign-out. (A page with a text above is there once.)
// `others`: the app has said that there is something, also when nothing is found.
async function allNow(who: string, others: boolean): Promise<UnsentText[]> {
  await readCopies()
  const texts = textsNow(who)
  const { copies, changes } = deviceCopies.get()
  const { change } = tk.signOut
  // Pages without a title that no list has said the words of: the device is asked, for those that are named.
  const nameless: Promise<void>[] = []
  for (const c of copies) {
    const items = changes.get(c.space)?.items ?? []
    // (`raw` is what was done, by which it is told from another change; the name is only shown.)
    const more = (id: string, raw: string, name: string, goes: UnsentText['goes']) =>
      texts.push({ kind: 'device', id: `device:${c.space}/${id}`, ref: '', space: c.space, raw, name, goes })
    // As the lists have them, in whichever organization the space was opened.
    const ids = items.flatMap((x) => (x.page ? [x.page] : []))
    const known = appClients().map((qc) => (ids.length ? knownPages(qc, c.space, ids) : new Map<string, never>()))
    for (const x of items) {
      if (x.page && texts.some((y) => y.kind === 'page' && y.ref === draftRef(who, c.space, x.page!))) continue
      const say = x.kind === 'new' || x.kind === 'moved' || x.kind === 'deleted' ? change[x.kind] : change.changed
      const page = x.page ? known.map((k) => k.get(x.page!)).find((k) => k?.title !== undefined) : undefined
      const shown = shownName(x.page, x.path, page)
      more(x.page ?? `/${x.path ?? ''}`, `${x.kind} ${x.path ?? ''}`, say(shown.text), whyHeld(x) ? 'stays' : 'send')
      if (x.page && shown.untitled && !page && x.kind !== 'deleted' && texts.length <= NAMED) {
        const it = texts.at(-1)!
        const read = copiedPage(c.space, x.page).then((p) => {
          const as = p?.draft ?? p
          const words = as ? nameOfText(as.meta.title, as.body) : ''
          if (words) it.name = say(words)
        })
        nameless.push(read)
      }
    }
    // What it did not name.
    if (c.unsent > items.length) more('', '', c.name, 'send')
    if (c.aside) texts.push(beside(c.space, tk.signOut.aside(c.aside, c.name), String(c.aside)))
  }
  if (others && !texts.some((x) => x.kind === 'device')) texts.push(beside('', tk.signOut.others, ''))
  await Promise.all(nameless)
  return texts
}

interface Settled {
  // To be deleted here.
  remove: UnsentText[]
  changes?: LeaveChanges
}
const NOTHING: Settled = { remove: [] }

// Whether the person has what is on this device deleted, so that they can sign out.
async function askToDiscard({ signal, held = false }: SignOutOptions): Promise<boolean> {
  if (signal?.aborted) return false
  const withdraw = () => signOutAsk.answer(null)
  signal?.addEventListener('abort', withdraw, { once: true })
  const answer = await signOutAsk.ask({ broken: true, texts: [], held, keeps: false })
  signal?.removeEventListener('abort', withdraw)
  return answer === 'delete' && !isSignedOut()
}

// Asks what is to become of them, until that is done or the person stays (null).
async function settleTexts(
  qc: QueryClient,
  who: string,
  same: () => boolean,
  { signal, held = false }: SignOutOptions,
  others = false,
): Promise<Settled | null> {
  let texts = await allNow(who, others)
  let left: Map<string, Why> | undefined
  while (texts.length > 0) {
    if (!same()) return null
    const ofDevice = texts.some((x) => x.kind === 'device')
    const keeps = keepsAtSignOut() && !ofDevice
    // What is of no kept space stays here as it is, where the app leaves it.
    const exports = exportsAtSignOut() && ofDevice && (keepsAtSignOut() || texts.every((x) => x.kind === 'device'))
    const withdraw = () => signOutAsk.answer(null)
    if (signal?.aborted) return null
    signal?.addEventListener('abort', withdraw, { once: true })
    const answer = await signOutAsk.ask({ texts, left, held, keeps, exports })
    signal?.removeEventListener('abort', withdraw)
    if (answer === null || !same() || isSignedOut()) return null
    if (answer === 'keep') return NOTHING
    if (answer === 'export') return { remove: [], changes: 'export' }
    if (answer === 'delete') {
      const asked = texts
      const now = await allNow(who, others)
      const since = now.filter((x) => !asked.some((y) => sameText(x, y)))
      if (since.length === 0 || (keeps && !since.some((x) => x.kind === 'device')))
        return { remove: asked, changes: ofDevice ? 'discard' : undefined }
      // An app that takes everything away would take these unseen.
      texts = now
      left = undefined
      continue
    }
    const stop = new AbortController()
    left = await send(qc, who, texts, stop)
    if (!same() || isSignedOut()) return null
    texts = await allNow(who, others)
    if (stop.signal.aborted) {
      if (texts.length === 0) return null
      left = undefined
      continue
    }
    // What nobody can send from here stays, as was said.
    if (keeps && texts.every((x) => x.goes === 'stays' && x.kind !== 'device')) return NOTHING
  }
  return NOTHING
}

async function send(qc: QueryClient, who: string, texts: UnsentText[], stop: AbortController) {
  const progress = (at: number, of: number) =>
    signOutAsk.phase({
      is: 'sending',
      at,
      of,
      stopping: stop.signal.aborted,
      stop: () => {
        stop.abort()
        progress(at, of)
      },
    })
  progress(1, texts.filter((x) => x.goes === 'send').length)
  try {
    const { sendNow } = await import('@/editor/draftSender')
    const mine = texts.filter((x) => x.kind !== 'device' && x.kind !== 'share')
    const left = await sendNow(who, mine, {
      signal: stop.signal,
      onProgress: progress,
      onSent: (space, page) => draftSent(qc, who, space, page),
      onNote: (space) => noteSent(qc, space),
    })
    // The app sends its own, with what this window has just handed over to it.
    await readCopies()
    for (const c of deviceCopies.get().copies) {
      if (stop.signal.aborted) break
      if (c.unsent === 0) continue
      const why = await sendCopy(c.space, stop.signal)
      const said = why === 'offline' ? 'answer' : 'now'
      if (why !== null)
        texts.filter((x) => x.kind === 'device' && x.space === c.space).forEach((x) => left.set(x.id, said))
    }
    return left
  } catch {
    // Its code could not be read, or the locks failed.
    return new Map(texts.map((x) => [x.id, 'answer' as Why]))
  }
}
