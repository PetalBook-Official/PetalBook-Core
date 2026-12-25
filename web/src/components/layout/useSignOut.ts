import { useNavigate } from 'react-router'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, isSignedOut } from '@/api/client'
import { applySession } from '@/api/hooks'
import type { Why } from '@/editor/draftSender'
import { draftSent, noteSent } from '@/editor/draftSent'
import { keepHere } from '@/editor/leaveRule'
import { discardOpen, flushAllSaves, unsavedEditors } from '@/editor/saveController'
import { deleteTexts, sameText, unsentOf, type UnsentText } from '@/editor/unsentOf'
import { signOutTo } from '@/lib/auth'
import { notesSaved } from '@/lib/capture'
import { didNotLeave, mayLeave, withoutAsking } from '@/lib/leaving'
import { actingPersonId } from '@/lib/currentPerson'
import { keepMadeFor } from '@/lib/currentTenant'
import { keepsAtSignOut } from '@/lib/shell'
import { syncedPrefs } from '@/lib/syncedPrefs'
import { viewAsId } from '@/lib/viewAs'
import { t } from '@/i18n'
import { signOutAsk } from './signOutAsk'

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

const within = (ms: number, work: Promise<unknown> | undefined) =>
  Promise.race([work, new Promise((r) => setTimeout(r, ms))]).catch(() => undefined)

// One at a time: a second press, or another button, does nothing.
let leaving = false

// Signs the person out, and goes to the sign-in page. Every button that does so calls this one. Says whether they are.
export function useSignOut(): (options?: SignOutOptions) => Promise<boolean> {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return async (options = {}) => {
    if (leaving) return false
    leaving = true
    try {
      return await signOut(qc, () => void navigate('/login', { replace: true }), options)
    } finally {
      signOutAsk.close()
      leaving = false
    }
  }
}

async function signOut(qc: QueryClient, toLogin: () => void, o: SignOutOptions): Promise<boolean> {
  // The session to end is this person's: the answers and the saving take a while, and another may sign in meanwhile.
  const madeFor = keepMadeFor()
  const who = actingPersonId()
  const same = () => actingPersonId() === who
  const stay = () => {
    didNotLeave()
    return false
  }
  // Asked before anything ends: a refusal leaves the session and the page as they are.
  if (!(await mayLeave(o.signal))) return false
  if (!same()) return stay()
  // What is typed goes to the server first, if it will take it within a few seconds.
  await within(4000, Promise.all([flushAllSaves(), notesSaved()]))
  if (!same()) return stay()
  // What it did not take is asked about. (Of a view as a person nothing is on this device.)
  const texts = who === null || viewAsId() !== null ? nothing : await settleTexts(qc, who, same, o)
  if (!texts || !same()) return stay()
  signOutAsk.phase({ is: 'leaving' })
  // What was set since the last batch goes to the person's file before the session ends.
  if (!o.held) await within(2000, syncedPrefs()?.flush())
  if (!same()) return stay()
  let idp: string | null
  try {
    idp = await madeFor(() => api.logout(texts.keep))
  } catch (e) {
    stay()
    if (!same()) return false
    const message = e instanceof Error ? e.message : t.auth.failed
    if (o.onError) o.onError(message)
    else toast.error(message)
    return false
  }
  // Only now, and before the editors go: they write what they have once more.
  if (texts.remove.length > 0) {
    deleteTexts(texts.remove)
    discardOpen((mark) => texts.remove.some((x) => x.mark === mark))
  }
  syncedPrefs()?.reset()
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

// What becomes of the texts. `keep`: some stay on this device, which an app is told.
interface Settled {
  remove: UnsentText[]
  keep: boolean
}
const nothing: Settled = { remove: [], keep: false }

// The texts of the person that the server does not have, as the editors have them now.
function textsNow(who: string): UnsentText[] {
  unsavedEditors().forEach(keepHere)
  return unsentOf(who)
}

// Asks what is to become of them, until that is done or the person stays (null).
async function settleTexts(
  qc: QueryClient,
  who: string,
  same: () => boolean,
  { signal, held = false }: SignOutOptions,
): Promise<Settled | null> {
  const keeps = keepsAtSignOut()
  let texts = textsNow(who)
  let left: Map<string, Why> | undefined
  while (texts.length > 0) {
    const withdraw = () => signOutAsk.answer(null)
    if (signal?.aborted) return null
    signal?.addEventListener('abort', withdraw, { once: true })
    const answer = await signOutAsk.ask({ texts, left, held, keeps })
    signal?.removeEventListener('abort', withdraw)
    if (answer === null || !same() || isSignedOut()) return null
    if (answer === 'keep') return { remove: [], keep: true }
    if (answer === 'delete') {
      const asked = texts
      const since = textsNow(who).filter((x) => !asked.some((y) => sameText(x, y)))
      if (since.length === 0 || keeps) return { remove: asked, keep: since.length > 0 }
      // An app that takes everything away would take these unseen.
      texts = textsNow(who)
      left = undefined
      continue
    }
    const stop = new AbortController()
    left = await send(qc, who, texts, stop)
    if (!same() || isSignedOut()) return null
    texts = textsNow(who)
    if (stop.signal.aborted) {
      if (texts.length === 0) return null
      left = undefined
      continue
    }
    // What nobody can send from here stays, as was said.
    if (keeps && texts.every((x) => x.goes === 'stays')) return { remove: [], keep: texts.length > 0 }
  }
  return nothing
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
    return await sendNow(who, texts, {
      signal: stop.signal,
      onProgress: progress,
      onSent: (space, page) => draftSent(qc, who, space, page),
      onNote: (space) => noteSent(qc, space),
    })
  } catch {
    // Its code could not be read, or the locks failed.
    return new Map(texts.map((x) => [x.id, 'answer' as Why]))
  }
}
