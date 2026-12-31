// Sends the texts that wait on this device by itself once the server can be reached (docs/design/storage-and-sync.md,
// 4.4, "Sent by itself"): what an editor did not get through before it was left. It writes what the editor would have
// written, a draft on the server, and only where nothing is to be decided: `planRestore` says so, as when the page is
// opened. Everything else stays as it is, for the page to ask about.

import { api, ApiError, isConflict, isSignedOut, spaceApi } from '@/api/client'
import { connection } from '@/api/exchange'
import type { Page, PageMeta, SavePageInput, SpaceInfo } from '@/api/types'
import { currentPersonId, runAs } from '@/lib/currentPerson'
import { isNewerFormat } from '@/lib/pageFormat'
import { currentTenantId, runInTenant } from '@/lib/currentTenant'
import { loadCapture, makeNote, maybeMade, noteBody, noteLock, takeCapture, wouldRepeat } from '@/lib/capture'
import { sendTodos } from '@/lib/keptTodos'
import { canWrite, permissionsOf } from '@/lib/permissions'
import { tzOffset } from '@/lib/templates'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { planRestore, takenOut, type RestorePlan } from './draftRestore'
import { isKept, keepsAnswersOf } from '@/lib/deviceSides'
import {
  announce,
  clearDraftIf,
  confirmDraft,
  draftTokenOf,
  loadDraft,
  rebaseDraft,
  type StoredDraft,
} from './draftStore'
import { alone, pageOf } from './pageLock'
import { oursOf } from './reconcile'
import { buildSave, draftAsPage, openEditor, othersOf, type Draft } from './saveController'
import { unsentOf, type UnsentText } from './unsentOf'
import { judge, laterIn, onUnsent, unsentToSend } from './unsentTexts'

// In milliseconds; each between two values at random, so that not every device and window comes at once.
export const pace = {
  // After the app has started, or something was left unsent.
  start: [2_000, 5_000],
  // The server is back: after the editors that are open (within 5 seconds), and longer when it had been away for all.
  back: [1_000, 3_000],
  backForAll: [3_000, 20_000],
  // Another window sends, or has the page open.
  busy: [30_000, 60_000],
  // After a failure: this, twice as long each time, up to the longest, each up to half longer.
  first: 5_000,
  longest: 5 * 60_000,
  // The longest that a time the server names is believed.
  asked: 10 * 60_000,
}
const between = ([from, to]: number[]) => from + Math.random() * (to - from)

// What the server has now: `stored`, null when it dropped the draft.
export type OnSent = (space: string, page: string, stored: { meta: PageMeta; body: string } | null) => void

// Why a text was not sent, as a person is told it.
export type Why =
  // The page, or the draft the server has, is not what the text was typed on.
  | 'conflict'
  // They may not write there.
  | 'right'
  | 'gone'
  // The page is open in another window.
  | 'elsewhere'
  // The server did not answer, or failed.
  | 'answer'
  // Of a quick note: no answer came to an earlier sending, so its page may be there.
  | 'maybe'
  // The space takes no quick notes.
  | 'place'
  // Not possible at the moment, for a reason of the space or the account.
  | 'now'
type Outcome =
  // On the server, or no longer there to send.
  'done' | { kind: 'attention' | 'later'; why: Why }
const attention = (why: Why): Outcome => ({ kind: 'attention', why })
const later: Outcome = { kind: 'later', why: 'now' }

// The sender has nothing more to do for this person.
class Over extends Error {}

const REFUSED = ['no_permission', 'space_disabled']
// No try changes it: not made for this, or no room.
const FOR_GOOD = [501, 505, 507]
// What a refusal says: of this text (it needs the person, or passes), or of the server, which all of them wait for.
function meaning(e: unknown): 'attention' | 'later' | 'over' | 'failure' {
  if (e instanceof Over) return 'over'
  if (!(e instanceof ApiError)) return 'attention'
  const gate = (e.body as { tenant?: unknown } | undefined)?.tenant
  if (typeof gate === 'string' && gate) return 'later'
  if (e.status === 401) return 'over'
  // The space's remote is away, the space is being fetched, or it is one that only an update of the app opens.
  if (e.code === 'unavailable' || e.code === 'newer' || e.code === 'restoring') return 'later'
  // (426: the app has to be updated first, which starts it anew.)
  if (e.status === 0 || [408, 426, 429].includes(e.status)) return 'failure'
  if (e.status >= 500) return FOR_GOOD.includes(e.status) ? 'attention' : 'failure'
  // The account is held (terms, a passkey), not the text refused.
  if (e.status === 403 && !REFUSED.includes(e.code)) return 'later'
  return 'attention'
}

const normalize = (md: string) => docToMarkdown(markdownToDoc(md))

// What the editor would store for a text that `plan` says goes up (SaveController.storeStep), and what it is typed on.
// `input` null: the draft that is there says it. `asFile`: it is the file's text again.
function toStore(page: Page, plan: RestorePlan & { kind: 'local' }) {
  const { draft: server, ...file } = page
  const { doc, markdown, typed } = plan.content
  const text: Draft = {
    ...plan.content.fields,
    body: doc ? docToMarkdown(doc) : typed ? markdown : (server ?? page).body,
    ...(typed ? { bodyTyped: true } : {}),
  }
  const on = plan.seed.textBase
  const base: Page = on ? { ...file, rev: on.base, meta: on.meta } : file
  const usable = server && !server.stale && !(on && server.merged)
  const shown = usable ? draftAsPage(file, server) : base
  let input: SavePageInput | null = buildSave(shown, text, () => normalize(shown.body))
  if (on && !usable) input ??= { baseRev: base.rev, meta: base.meta, body: base.body }
  const asFile = buildSave(file, text, () => normalize(file.body)) === null
  return { input, asFile, base }
}

// Sends for one person, as long as they are `wanted`.
function sending(person: string, wanted: () => boolean, onSent: OnSent) {
  // Every request is made for this person, which api/client checks again as it goes out, and asked for only while they
  // are the one signed in.
  const ask = <T>(make: () => Promise<T>, tenant?: string): Promise<T> => {
    if (!wanted()) return Promise.reject(new Over())
    const go = () => (tenant === undefined ? make() : runInTenant(tenant, make))
    return person === 'local' ? go() : runAs(person, go)
  }

  // The spaces as they are now, read once for a round. The organization is named each time: the window may move to
  // another one meanwhile.
  function places() {
    const own = currentTenantId() ?? undefined
    const lists = new Map<string, Promise<SpaceInfo[]>>()
    const list = (tenant?: string) => {
      const key = tenant ?? ''
      let l = lists.get(key)
      if (!l) lists.set(key, (l = ask(() => api.spaces(undefined, true), tenant).then((r) => r.spaces)))
      return l
    }
    return async (id: string): Promise<{ info: SpaceInfo; tenant?: string }> => {
      const here = (await list(own)).find((s) => s.id === id)
      if (here) return { info: here, tenant: own }
      const { tenant } = await ask(() => api.spaceTenant(id, undefined, true))
      const there = (await list(tenant)).find((s) => s.id === id)
      return { info: there ?? (await ask(() => api.openedSpace(id, undefined, true), tenant)).space, tenant }
    }
  }

  async function send(found: StoredDraft, place: ReturnType<typeof places>): Promise<Outcome> {
    let draft = found
    const [, space, id] = draft.id.split('/').map(decodeURIComponent)
    const { info, tenant } = await place(space)
    // (An archived one is not woken for this.)
    if (info.disabled || info.readOnly || info.storage?.cache === 'archived') return attention('right')
    if (info.storage?.cache === 'restoring') return later
    const client = await ask(async () => spaceApi(space, tenant))
    // Somebody may store or save something between the question and the answer: then it is asked anew, once.
    for (let again = false; ; again = true) {
      const page = await ask(() => client.getPage(id, undefined, true), tenant)
      if (!permissionsOf(info).erase && page.pageAccess?.access !== 'edit') return attention('right')
      // Made by a newer version since: the text stays here.
      if (isNewerFormat(page)) return attention('right')
      const plan = planRestore(page, draft, docToMarkdown, normalize)
      // (Also when the server has this very text, but as a draft it cannot merge: it never writes that by itself, and the
      // mark is what says so.)
      if (plan.kind === 'conflict') return attention('conflict')
      if (plan.kind !== 'local') {
        // The server has it, or a text that comes after it.
        if (plan.kind !== 'server' && !plan.dropLocal) return attention('conflict')
        clearDraftIf(draft.id, draft.token)
        return 'done'
      }
      if (takenOut(page, draft)) return attention('conflict')
      const { input, asFile, base } = toStore(page, plan)
      if (!input && !asFile) return attention('conflict')
      // Typed on meanwhile: that is another text, for the next round.
      if (draftTokenOf(draft.id) !== draft.token) return 'done'
      const prev = page.draft?.version ?? ''
      try {
        if (asFile) {
          if (prev) await ask(() => client.deleteDraft(id, prev, page.rev, true), tenant)
          clearDraftIf(draft.id, draft.token)
          announce(draft.id, page.rev, null)
          onSent(space, id, null)
          return 'done'
        }
        const body = input!
        // First the copy here learns what goes out, as in the editor: if no answer comes, what may have landed is
        // recognized by that, and by the mark.
        const sent = [...plan.seed.ours, oursOf(body.baseRev, body)]
        const learn = (there: { held?: string; lost?: string }) =>
          rebaseDraft(draft.id, draft.token, plan.seed.lineage, sent, othersOf(base.meta), there)
        learn({ held: prev || undefined, lost: draft.mark })
        const mark = draft.mark === undefined ? {} : { mark: draft.mark }
        const receipt = await ask(() => client.putDraft(id, { ...body, prev, ...mark }, { quiet: true }), tenant)
        if (!receipt.stale) {
          if (isKept(space) || keepsAnswersOf(person, tenant ?? '', space))
            confirmDraft(draft.id, draft.token, receipt.version)
          else clearDraftIf(draft.id, draft.token)
        }
        announce(draft.id, page.rev, receipt.version)
        onSent(space, id, body)
        if (!receipt.stale) return 'done'
        // Kept beside a page that has moved on: the copy stays until a look says that the text is in the page after all.
        learn({ held: receipt.version })
        if (again) return attention('conflict')
      } catch (e) {
        if (!isConflict(e)) throw e
        if (again) return attention('conflict')
      }
      const now = loadDraft(draft.id)
      if (now?.token !== draft.token) return 'done'
      draft = now
    }
  }

  return { ask, places, send }
}
const isPerson = (person: string) => !isSignedOut() && (person === 'local' || currentPersonId() === person)

export function startSending(person: string, onSent: OnSent): () => void {
  let stopped = false
  const wanted = () => !stopped && isPerson(person)
  const { places, send } = sending(person, wanted, onSent)

  // --- when ---
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  let notBefore = 0
  let failures = 0
  let running = false
  let left = false
  // How often each failed: one that always does is tried after the others.
  const failed = new Map<string, number>()

  // Within `ms`, or sooner when that was said already.
  function plan(ms: number) {
    if (stopped) return
    if (running) {
      left = true
      return
    }
    const at = Math.max(performance.now() + ms, notBefore)
    if (timer !== undefined && due <= at) return
    clearTimeout(timer)
    due = at
    timer = setTimeout(() => void round(), at - performance.now())
  }

  async function round() {
    timer = undefined
    due = Infinity
    if (running) return
    let next: number | undefined
    if (wanted() && unsentToSend().length > 0) {
      running = true
      left = false
      try {
        if (await connection.decided()) next = await all()
      } catch (e) {
        // No answer of a request: the locks failed, or this is wrong. What is left is tried again below.
        console.error(e)
      }
      running = false
    }
    // While it cannot be reached nothing is asked: `onBack` begins anew.
    if (connection.state() === 'away') return
    if (next !== undefined) return plan(next)
    if (left) return plan(between(pace.start))
    // Typed on meanwhile, or the session has ended: later. One that has to wait: when it is due.
    const rest = unsentToSend().length > 0 ? between(pace.busy) : laterIn()
    if (rest !== undefined) plan(rest + Math.random() * pace.first)
  }

  // One after the other; returns when to go on, if anything is left for that. One window sends for all.
  async function all(): Promise<number | undefined> {
    let next: number | undefined
    const mine = await alone(`send/${encodeURIComponent(person)}`, async () => {
      const place = places()
      const list = unsentToSend().sort((a, b) => (failed.get(a) ?? 0) - (failed.get(b) ?? 0))
      for (const ref of list) {
        if (!wanted()) return
        let token = ''
        const one = async () => {
          const draft = loadDraft(ref)
          if (!draft || draft.confirmed !== undefined) return
          token = draft.token
          const outcome = await send(draft, place)
          if (outcome !== 'done') judge(ref, token, outcome.kind)
        }
        try {
          // Not beside an editor: that one saves.
          if (!(await alone(pageOf(ref), one))) {
            next = between(pace.busy)
            continue
          }
          failures = 0
          notBefore = 0
          failed.delete(ref)
        } catch (e) {
          const what = meaning(e)
          if (what === 'over') {
            // Whoever is signed in now is not known to be this person.
            next = pace.longest
            return
          }
          if (what !== 'failure') {
            judge(ref, token, what)
            continue
          }
          failed.set(ref, (failed.get(ref) ?? 0) + 1)
          const { waits, retryAfter } = e as ApiError
          const wait = Math.min(pace.first * 2 ** failures++, pace.longest) * (1 + Math.random() / 2)
          const asked = Math.min((waits ?? retryAfter ?? 0) * 1000, pace.asked) * (1 + Math.random() / 4)
          next = Math.max(wait, asked)
          notBefore = performance.now() + next
          return
        }
      }
    })
    return mine ? next : between(pace.busy)
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible') plan(between(pace.start))
  }
  document.addEventListener('visibilitychange', onVisible)
  const off = [
    onUnsent(() => plan(between(pace.start))),
    connection.onBack((serverWasAway) => {
      failures = notBefore = 0
      clearTimeout(timer)
      timer = undefined
      plan(between(serverWasAway ? pace.backForAll : pace.back))
    }),
  ]
  plan(between(pace.start))
  return () => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    off.forEach((fn) => fn())
  }
}

// --- at once, because the person says so ---------------------------------------------------

// How long somebody else is waited for: another sender, who has the page open, an editor of this window.
export const patience = { sender: 10_000, page: 5_000, editor: 5_000, step: 200 }

async function patiently<T>(ms: number, signal: AbortSignal | undefined, name: string, fn: () => Promise<T>) {
  for (const until = performance.now() + ms; ;) {
    const got = await alone(name, fn)
    if (got || signal?.aborted || performance.now() >= until) return got
    await new Promise((r) => setTimeout(r, patience.step))
  }
}

export interface SendNow {
  onSent: OnSent
  // A quick note became a page of this space.
  onNote: (space: string) => void
  // The text that is being sent, counted from 1.
  onProgress?: (at: number, of: number) => void
  // Ends the round after the text that is on its way.
  signal?: AbortSignal
}

// Sends these texts of the person one after another, whatever was found out about them before (somebody pressed the
// button), as the sending by itself does: nothing is decided here either. Resolves to those that were not sent, by their
// `id`, and why; a round that was ended says nothing of the ones it did not come to. What is on this device afterwards is
// for the caller to look at.
export async function sendNow(person: string, texts: UnsentText[], o: SendNow): Promise<Map<string, Why>> {
  const left = new Map<string, Why>()
  const list = texts.filter((x) => x.goes === 'send')
  const { ask, places, send } = sending(person, () => isPerson(person), o.onSent)
  const place = places()

  // An editor of this window saves its own text.
  async function byEditor(ref: string, space: string): Promise<Why | null | undefined> {
    const page = decodeURIComponent(ref.split('/')[2])
    const editor = openEditor(space, page)
    if (!editor) return undefined
    await Promise.race([editor.flush(), new Promise((r) => setTimeout(r, patience.editor))]).catch(() => undefined)
    const copy = loadDraft(ref)
    if (!copy || copy.confirmed !== undefined) return null
    const { state } = editor.getSnapshot()
    return state === 'conflict' ? 'conflict' : editor.hasUnsaved() ? 'answer' : 'now'
  }
  async function page({ ref, space }: UnsentText): Promise<Why | null> {
    const own = await byEditor(ref, space)
    if (own !== undefined) return own
    let token = ''
    const got = await patiently(patience.page, o.signal, pageOf(ref), async (): Promise<Why | null> => {
      const draft = loadDraft(ref)
      if (!draft || draft.confirmed !== undefined) return null
      token = draft.token
      try {
        const outcome = await send(draft, place)
        if (outcome === 'done') return null
        judge(ref, token, outcome.kind)
        return outcome.why
      } catch (e) {
        const what = meaning(e)
        if (what === 'attention' || what === 'later') judge(ref, token, what)
        throw e
      }
    })
    return got ? got.value : 'elsewhere'
  }
  async function note({ id: key, space }: UnsentText): Promise<Why | null> {
    const got = await patiently(patience.page, o.signal, noteLock(key), async (): Promise<Why | null> => {
      // Read once nobody else can be sending it.
      const text = loadCapture(key)
      const body = noteBody(text)
      if (body === null) return null
      const { info, tenant } = await place(space)
      if (info.storage?.cache === 'restoring') return 'now'
      if (info.disabled || info.storage?.cache === 'archived' || !info.inbox || !canWrite(info)) return 'place'
      const client = await ask(async () => spaceApi(space, tenant))
      const input = { folder: info.inbox, body, tz: tzOffset() }
      if (wouldRepeat(key, input)) return 'maybe'
      await makeNote(key, input, (id) => ask(() => client.createPage(input, { quiet: true, id }), tenant))
      takeCapture(key, text)
      o.onNote(space)
      return null
    })
    return got ? got.value : 'elsewhere'
  }

  // (All of them go at the first one.)
  async function todo({ id }: UnsentText): Promise<Why | null> {
    await sendTodos()
    return unsentOf(person).some((x) => x.id === id) ? 'now' : null
  }

  const round = async () => {
    for (const [i, text] of list.entries()) {
      if (o.signal?.aborted) return
      o.onProgress?.(i + 1, list.length)
      try {
        const why = await (text.kind === 'note' ? note(text) : text.kind === 'todo' ? todo(text) : page(text))
        if (why) left.set(text.id, why)
      } catch (e) {
        const what = meaning(e)
        if (what === 'attention' || what === 'later') {
          const { code, status } = e as Partial<ApiError>
          left.set(text.id, code === 'not_found' ? 'gone' : what === 'attention' && status === 403 ? 'right' : 'now')
          continue
        }
        // The server, or the session: it would be the same for the others.
        for (const x of list.slice(i)) left.set(x.id, 'answer')
        const body = text.kind === 'note' && noteBody(text.raw ?? '')
        if (body && maybeMade(text.id, body)) left.set(text.id, 'maybe')
        return
      }
    }
  }
  if (!(await patiently(patience.sender, o.signal, `send/${encodeURIComponent(person)}`, round)) && !o.signal?.aborted)
    for (const x of list) left.set(x.id, 'now')
  return left
}
