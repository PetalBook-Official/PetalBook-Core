// The copy from this device to the account as the app runs it: what there is to copy, the one run there can be, and where
// it stands. It goes on while the window it was started in is closed. The steps are lib/copyToAccount.

import { useEffect, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { deviceLocal } from '@/api/deviceLocal'
import { connection } from '@/api/exchange'
import { invalidateListings, useSession } from '@/api/hooks'
import { personalSpaceOf, serverOf } from '@/api/toAccount'
import { todoKeys } from '@/api/todos'
import type { Handover, SpaceInfo } from '@/api/types'
import { useOtherPlace } from '@/components/places/usePlaces'
import { useSystemOffline } from '@/hooks/use-system-offline'
import { tcp } from '@/i18n/copyPages'
import {
  begun,
  copyToAccount,
  outcome,
  toNote,
  withOutcome,
  type CopyChoice,
  type CopyPorts,
  type CopyResult,
  type CopyStep,
} from './copyToAccount'
import { usePrefsSettled } from './onboarding'
import { canWrite } from './permissions'
import { asksLocal } from './deviceStorage'
import { appClients } from './tenantClient'
import { getTodoEmail } from './todoPrefs'
import { viewAsId } from './viewAs'

/** What the device has that can be copied, and what was copied before. */
export interface CopyOffer {
  // Those with a page.
  spaces: { id: string; name: string; pages: number }[]
  // The open ones.
  todos: number
  record: Handover
}

async function readOffer(who: string, signal: AbortSignal): Promise<CopyOffer> {
  const [{ spaces }, record] = await Promise.all([deviceLocal.spaces(signal), deviceLocal.record(who, signal)])
  const offer: CopyOffer = { spaces: [], todos: 0, record }
  for (const { id, name } of spaces) {
    // One that cannot be opened (a newer version of the app has used it) does not hide the others.
    const tree = await deviceLocal.tree(id, signal).catch((e: unknown) => {
      if (signal.aborted) throw e
      return null
    })
    const pages = tree?.folders.reduce((n, f) => n + f.pages, 0) ?? 0
    if (pages > 0) offer.spaces.push({ id, name, pages })
  }
  let cursor: string | undefined
  do {
    const list = await deviceLocal.todos(cursor, signal)
    offer.todos += list.items.length
    cursor = list.next || undefined
  } while (cursor)
  return offer
}

const offerKey = (who: string) => ['copy-to-account', 'offer', who] as const
const personalKey = (who: string) => ['copy-to-account', 'personal', who] as const

/** Who would copy: the person signed in, in the account place, where this device's pages were used and their
 * engine can be asked from here (a phone's shell alone lets it). */
export function useCopier(): string | null {
  const session = useSession().data
  const used = useOtherPlace()
  if (!asksLocal() || !used || viewAsId() !== null || session?.mode !== 'accounts') return null
  return session.user?.id ?? null
}

export const useCopyOffer = (who: string | null) =>
  useQuery({
    queryKey: offerKey(who ?? ''),
    queryFn: ({ signal }) => readOffer(who!, signal),
    enabled: who !== null,
    // The device answers without a network. What is written there comes back with the page being shown.
    networkMode: 'always',
    staleTime: 0,
    retry: false,
  })

/** The space that the copies go to; null where there is none. */
export const usePersonalSpace = (who: string | null) =>
  useQuery<SpaceInfo | null>({
    queryKey: personalKey(who ?? ''),
    queryFn: ({ signal }) => personalSpaceOf(who!, signal),
    enabled: who !== null,
    staleTime: 0,
  })

export const hasCopies = (o: CopyOffer | undefined): o is CopyOffer => !!o && (o.spaces.length > 0 || o.todos > 0)

export const useCopyOffline = (): boolean => {
  const away = useSyncExternalStore(connection.subscribe, () => connection.state() === 'away')
  return useSystemOffline() || away
}

/** The question of the introduction. */
export interface CopyAsked {
  who: string
  personal: string | null
  offer: CopyOffer
}

/**
 * The question while it is still to be put to who is signed in; null where there is none. Without a personal space that
 * can be written it is about the to-dos alone.
 */
export function useCopyAsk(): CopyAsked | null {
  const who = useCopier()
  const offer = useCopyOffer(who).data
  const said = useSyncExternalStore(subscribe, () => yes)
  const wanted = hasCopies(offer) && !offer.record.asked && said !== who
  const own = usePersonalSpace(wanted ? who : null).data
  if (!wanted || own === undefined || who === null) return null
  const personal = canWrite(own ?? undefined) ? own!.id : null
  const spaces = personal === null ? [] : offer.spaces
  return spaces.length || offer.todos ? { who, personal, offer: { ...offer, spaces } } : null
}

/** The answer yes: to the list, or without it where there is one thing to copy. */
export function chooseCopy(qc: QueryClient, asked: CopyAsked): void {
  // (The list is still to be answered: noted here, an app that ends now would not come back to it.)
  if (asked.offer.spaces.length + (asked.offer.todos > 0 ? 1 : 0) > 1) yes = asked.who
  else copyAll(qc, asked)
  showCopy(true)
}
/** All of it, as the introduction does. */
export const copyAll = (qc: QueryClient, { who, personal, offer }: CopyAsked): void =>
  startCopy(qc, who, personal, {
    spaces: offer.spaces.map(({ id, name }) => ({ id, name })),
    todos: offer.todos > 0,
  })

const forget = (who: string) => {
  for (const qc of appClients()) void qc.invalidateQueries({ queryKey: offerKey(who) })
}
// Every change of the record goes through here, one after the other: it is read again just before, so that none is undone
// by what another has read earlier. Gives what is kept.
let noting: Promise<unknown> = Promise.resolve()
function note(who: string, change: (now: Handover) => Handover): Promise<Handover> {
  const next = noting.then(async () => {
    const now = toNote(await deviceLocal.record(who))
    const then = change(now)
    if (then === now) return now
    await deviceLocal.note(who, then)
    await learn(who, then)
    return then
  })
  noting = next.catch(() => undefined)
  return next
}
// A reading of the device that is on its way has the record as it was, so it is ended first.
async function learn(who: string, record: Handover): Promise<void> {
  const clients = appClients()
  await Promise.all(clients.map((qc) => qc.cancelQueries({ queryKey: offerKey(who) })))
  for (const qc of clients)
    qc.setQueryData<CopyOffer>(offerKey(who), (o) => o && { ...o, record: { ...record, unsaved: o.record.unsaved } })
}

/** The question was answered with no. */
export const keepHere = (who: string): Promise<void> => answered(who)

/** The question is not asked again on this device. */
async function answered(who: string): Promise<void> {
  try {
    await note(who, (now) => ({ ...now, asked: true }))
  } catch {
    // Asked again another time.
  }
}

/** Looks what became of a copy that was interrupted, and notes it. */
export async function settleCopies(who: string, personal: string): Promise<void> {
  // (The run does it for itself.)
  if (state?.running) return
  const { spaces } = await deviceLocal.record(who)
  const server = serverOf(who, personal)
  for (const [id, was] of Object.entries(spaces)) {
    if (was.state !== 'sending') continue
    const is = await outcome({ server, wait: pause }, was)
    if (is) await note(who, (now) => withOutcome(now, id, was, is))
  }
}

// --- the run -----------------------------------------------------------------------------

export interface CopyRun {
  who: string
  running: boolean
  step: CopyStep | null
  // Once it is over.
  result: CopyResult | null
  personal: string | null
  // Pages chosen whose latest text is not in their files.
  unsaved: { space: string; title: string }[]
}
let state: CopyRun | null = null
let shown = false
// Who said yes to the question and has the list before them.
let yes: string | null = null
// Whether a copy that was interrupted may go on by itself: once at a start, and not after the person has taken it up.
let resumes = true
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
function set(next: CopyRun | null) {
  state = next
  listeners.forEach((fn) => fn())
}
export const useCopyRun = (): CopyRun | null => useSyncExternalStore(subscribe, () => state)
export const copying = (): boolean => !!state?.running

/** The window of the copy: any entry opens it, and there is one (components/places/CopyHost). */
export const useCopyShown = (): boolean => useSyncExternalStore(subscribe, () => shown)
export function showCopy(open: boolean): void {
  shown = open
  if (open) resumes = false
  listeners.forEach((fn) => fn())
}
/** What a run said is let go once it was read. A list that is closed is an answer to the question. */
export function closeCopy(): void {
  shown = false
  if (yes !== null && !state) void answered(yes)
  set(state?.running ? state : null)
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

export const complete = (r: CopyResult): boolean =>
  r.spaces.every(
    (s) =>
      s.kind === 'copied' &&
      s.skipped.length + s.more === 0 &&
      !(s.twice || s.doubled || s.part || s.unsure || s.before),
  ) &&
  !r.todos?.left.length &&
  !r.todos?.error

/** The pages and to-dos of a result in one line. */
export function summary(r: CopyResult): string {
  let pages = 0
  let left = 0
  for (const s of r.spaces) {
    if (s.kind === 'copied' || s.kind === 'partial') pages += s.pages
    if (s.kind === 'copied') left += s.skipped.length + s.more
  }
  const lines: string[] = []
  if (r.spaces.length)
    lines.push(pages === 0 && !complete(r) ? tcp.failed : left ? tcp.copiedLess(pages, left) : tcp.copied(pages))
  if (r.todos) {
    if (r.todos.error && !r.todos.copied && !r.todos.left.length) lines.push(tcp.todosFailed)
    else if (r.todos.copied || !r.todos.left.length) lines.push(tcp.todosCopied(r.todos.copied))
    if (r.todos.left.length) lines.push(tcp.todosLeft(r.todos.left.length))
  }
  return tcp.sentences(lines)
}

const isLost = (e: unknown) => e instanceof ApiError && !!e.lost
const gotNowhere = ({ spaces, todos }: CopyResult): boolean =>
  spaces.every((s) => s.kind === 'notSent' || ((s.kind === 'failed' || s.kind === 'unknown') && isLost(s.error))) &&
  (!todos || (isLost(todos.error) && !todos.copied))

/** Goes on with a copy that was interrupted, once at a start: with what is still open of what was chosen. */
export function useCopyResumes(who: string | null): void {
  const qc = useQueryClient()
  const offer = useCopyOffer(who).data
  const chosen = offer?.record.chosen
  const waits = useSyncExternalStore(subscribe, () => resumes) && !!chosen && !chosen.stopped
  const own = usePersonalSpace(waits ? who : null).data
  const offline = useCopyOffline()
  // (An e-mail with a time is one of the person's settings.)
  const settled = usePrefsSettled()
  useEffect(() => {
    if (!resumes || !waits || !who || !offer || !chosen || offline || !settled) return
    const spaces = offer.spaces.filter((s) => chosen.spaces.includes(s.id)).map(({ id, name }) => ({ id, name }))
    const todos = chosen.todos && offer.todos > 0
    if (!spaces.length && !todos) {
      resumes = false
      void note(who, (now) => ({ ...now, chosen: undefined })).catch(() => undefined)
      return
    }
    if (own === undefined) return
    const personal = canWrite(own ?? undefined) ? own!.id : null
    if (spaces.length && personal === null) return
    startCopy(qc, who, personal, { spaces, todos, resumed: true })
  }, [qc, who, waits, offer, chosen, own, offline, settled])
}

/** Copies what was chosen. One run at a time: while one goes on, this does nothing. */
export function startCopy(qc: QueryClient, who: string, personal: string | null, choice: CopyChoice): void {
  if (state?.running) return
  resumes = false
  set({ who, running: true, step: null, result: null, personal, unsaved: [] })
  void run(qc, who, personal, choice)
}

async function run(qc: QueryClient, who: string, personal: string | null, choice: CopyChoice): Promise<void> {
  const set1 = (change: Partial<CopyRun>) => state && set({ ...state, ...change })
  let result: CopyResult
  try {
    const { unsaved } = await deviceLocal.record(who)
    // Before anything is asked of the server, so that a copy that is interrupted is known at the next start.
    const record = await note(who, (now) => begun(now, choice))
    set1({
      unsaved: (unsaved ?? [])
        .filter((u) => choice.spaces.some((s) => s.id === u.space))
        .map(({ space, title }) => ({ space, title })),
    })
    const ports: CopyPorts = {
      account: who,
      folder: tcp.folder,
      maxImport: choice.spaces.length
        ? (await qc.fetchQuery({ queryKey: ['meta'], queryFn: ({ signal }) => api.meta(signal), staleTime: Infinity }))
            .maxImport
        : undefined,
      email: getTodoEmail(),
      wait: pause,
      now: Date.now,
      device: {
        page: deviceLocal.page,
        todos: deviceLocal.todos,
        exportPlan: deviceLocal.exportPlan,
        export: deviceLocal.export,
        note: (change) => note(who, change),
      },
      server: serverOf(who, personal),
    }
    result = await copyToAccount(ports, record, choice, (step) => set1({ step }))
  } catch (error) {
    // Nothing was sent yet.
    result = {
      spaces: choice.spaces.map((s) => ({ space: s.id, name: s.name, kind: 'failed' as const, error })),
      ...(choice.todos ? { todos: { copied: 0, left: [], error } } : {}),
    }
  }
  set1({ running: false, step: null, result })
  forget(who)
  for (const c of appClients()) {
    if (personal !== null && choice.spaces.length) void invalidateListings(c, personal)
    if (choice.todos) void c.invalidateQueries({ queryKey: todoKeys.all })
  }
  if (shown) return
  // One that went on by itself and did not get anywhere: the entry says that it is interrupted, as before.
  if (choice.resumed && gotNowhere(result)) return set(null)
  const all = complete(result) && !state?.unsaved.length
  if (all) toast.success(summary(result))
  else toast.warning(summary(result), { duration: 20_000, action: { label: tcp.show, onClick: () => showCopy(true) } })
  if (all) set(null)
}
