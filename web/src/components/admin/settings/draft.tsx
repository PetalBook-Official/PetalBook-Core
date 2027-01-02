import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react'
import type { Location } from 'react-router'
import { toast } from 'sonner'
import { isSettingsHop } from '@/components/settings/useSettings'
import { ApiError } from '@/api/client'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { addressSlug } from '@/lib/orgAddress'
import { UnsendableValueError, usePutSetting } from '@/api/admin'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import type { Question } from '@/components/sharing/widening'
import { tsh } from '@/i18n/sharing'
import { needsCapabilityConfirm, useCapabilityConfirm } from '../CapabilityConfirm'
import { tt } from '@/i18n/tenants'
import { tsec } from '@/i18n/security'
import { localized as dailyReason } from '../daily/words'
import { SaveBar } from './SaveBar'

const ts = tt.settings

// What sending one changed row came to: it went through (`affected`: how many tenants' own values it overrode), the
// server refused it (the row shows why and keeps what was typed), or the server wants the feature's switching off
// confirmed first (asked once the others are done).
export type RowResult = { status: 'saved'; affected?: number } | { status: 'failed' } | { status: 'confirm' }

// The request a row's change comes to: one setting, at the site's layer or (with `tenant`) at a tenant's.
export type RowChange = Parameters<ReturnType<typeof usePutSetting>['mutateAsync']>[0]

// What a row shows under its name after a save: that it went through, or why not.
export interface RowMessage {
  tone: 'error' | 'info'
  text: string
}

// The refusals of a sign-in setting that say what to do.
const SIGNIN_REFUSALS = new Set([
  'local_admin_required',
  'sso_only_with_registration',
  'captcha_site_key_required',
  'captcha_secret_required',
  'captcha_needs_public_url',
  'passkey_unavailable',
  'passkey_requirement_unsatisfiable',
])

const SAID_IN_FULL = new Set(['invalid', 'not_found', 'rate_limited'])

export function settingError(e: unknown, key?: string): string {
  // The daily text's refusals say what they are about: with a reason of their own, else in the server's sentence.
  if (key?.startsWith('daily.') && e instanceof ApiError && (e.reason || SAID_IN_FULL.has(e.code)))
    return dailyReason(e.reason) ?? e.message
  if (e instanceof UnsendableValueError) return ts.invalidSize
  if (!(e instanceof ApiError)) return ts.errors.other
  const own = (ts.errors as Record<string, string>)[e.code]
  const known = own ?? (SIGNIN_REFUSALS.has(e.code) ? (tsec.errors as Record<string, string>)[e.code] : undefined)
  return known ?? (e.message || ts.errors.other)
}

// What a row gives the page: the request its change comes to now.
export interface DraftRow {
  change: () => RowChange
  // The id of an entry of the page this one depends on: if that one was refused or canceled in the same Save, this one
  // is not sent and stays changed (turning off the borrowing of the site's mail, when the own mail server was refused).
  after?: () => string | undefined
  // What is asked before the change is sent (it opens something); not sent, and kept, where the answer is no.
  ask?: () => Question | null
}

// What a form that is not a row of settings (its own request, or several) gives the page: `prepare` takes what is typed
// at that moment and returns what sends it (true: it went through; false: it did not, and the form shows why itself);
// `discard` puts the form back to the server's values.
export interface DraftBlock {
  prepare: () => () => Promise<boolean>
  discard?: () => void
}
type Registered = DraftRow | DraftBlock

// What is typed in the rows, kept by the page under each row's id (`site:<key>`, `tenant:<tenant>:<key>`), not by the
// row: a row drawn anew (its server value read again, by a save of another row or not) finds its change still there.
// A row reads only its own entry, so typing in one does not draw the others again.
class RowStore {
  private edits = new Map<string, object>()
  private messages = new Map<string, RowMessage>()
  private listeners = new Set<() => void>()
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }
  private emit() {
    for (const l of this.listeners) l()
  }
  edit = (id: string) => this.edits.get(id)
  message = (id: string) => this.messages.get(id) ?? null
  setEdit(id: string, edit: object | undefined) {
    if (edit === undefined || Object.keys(edit).length === 0) {
      if (!this.edits.delete(id)) return
    } else this.edits.set(id, edit)
    this.emit()
  }
  setMessage(id: string, m: RowMessage | null) {
    if (m === null) {
      if (!this.messages.delete(id)) return
    } else this.messages.set(id, m)
    this.emit()
  }
  // Puts back the server's values (and drops what the rows said) of the rows whose ids pass `which`.
  clear(which: (id: string) => boolean) {
    let any = false
    for (const map of [this.edits, this.messages])
      for (const id of [...map.keys()])
        if (which(id)) {
          map.delete(id)
          any = true
        }
    if (any) this.emit()
  }
}

interface Draft {
  // The rows with a change that is not sent yet.
  changed: ReadonlySet<string>
  saving: boolean
  store: RowStore
  register: (id: string, row: Registered) => () => void
  setChanged: (id: string, changed: boolean) => void
  save: () => Promise<void>
  discard: () => void
  reset: (id: string) => void
  // Forgets the changes of the rows whose ids start so (the rows of a tenant no longer shown).
  forget: (prefix: string) => void
  // Whether the page may be left: true without changes, otherwise what the person answers to the question.
  mayLeave: () => Promise<boolean>
}

const DraftContext = createContext<Draft | null>(null)

// The page's draft, or null where a row stands on its own (it then has a Save button of its own).
export const useSettingsDraft = () => useContext(DraftContext)

// The ids of the rows on the page, in the order they are shown.
function inPageOrder(ids: Iterable<string>): string[] {
  const rank = new Map<string, number>()
  document.querySelectorAll<HTMLElement>('[data-setting-id]').forEach((el, i) => rank.set(el.dataset.settingId!, i))
  return [...ids].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity))
}

// Only a move to another page asks, or to another group of a tenant's settings (`group`, whose rows are not drawn
// together): a change of any other query (the category to bring into view) stays on this page.
function leavesPage(from: Location, to: Location) {
  // Personal settings open over this page and close back to it: nothing is left.
  if (isSettingsHop(from, to)) return false
  const group = (l: { search: string }) => new URLSearchParams(l.search).get('group')
  // The same page of another organization is another page: its tree is made again (TenantProvider).
  return from.pathname !== to.pathname || group(from) !== group(to) || addressSlug(from.key) !== addressSlug(to.key)
}

const lossOf = (n: number) => ({ title: ts.leaveUnsaved.title(n), text: ts.leaveUnsaved.text })

// Closing the tab, and going elsewhere in the app, ask first while something is changed.
function LeaveGuard({ count }: { count: number }) {
  const left = useRef(count)
  useEffect(() => {
    left.current = count
  }, [count])
  // The person said yes to the app's own question: the browser does not ask it again.
  const agreed = useRef(false)
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (left.current === 0 || agreed.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
  return (
    <LeaveQuestion
      asks={count > 0}
      lost={() => (left.current === 0 ? null : lossOf(left.current))}
      leaves={leavesPage}
      agreed={agreed}
    />
  )
}

// One page of settings saves as one: the page keeps what is typed in each row, each row tells the page when that differs
// from the server, and the page's Save sends each changed row's own request (there is no batch endpoint). The save bar,
// the leave check, the count of changes and the confirmation of a feature switched off are the page's. Inside another
// draft it is none of its own: what is in it saves with the page.
export function SettingsDraft(props: ComponentProps<typeof PageDraft>) {
  if (!useContext(DraftContext)) return <PageDraft {...props} />
  return (
    <div className={props.className} data-slot={props.slot ?? 'settings-draft'}>
      {props.children}
    </div>
  )
}

function PageDraft({
  children,
  className,
  slot = 'settings-draft',
  organization,
}: {
  children: ReactNode
  className?: string
  // What the wrapper is called to tests and styles, where a page has a name of its own for it.
  slot?: string
  // The organization picked on the page, where one is: the page's question is not kept, or asked, for one left.
  organization?: string
}) {
  const rows = useRef(new Map<string, Registered>())
  const [store] = useState(() => new RowStore())
  const [changed, setChangedSet] = useState<ReadonlySet<string>>(() => new Set())
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const now = useRef(changed)
  useEffect(() => {
    now.current = changed
  }, [changed])
  const put = usePutSetting()
  const send = useRef(put.mutateAsync)
  useEffect(() => {
    send.current = put.mutateAsync
  })

  // A change that opens something is asked about before it is sent, one question at a time.
  const [asking, setAsking] = useState<{ q: Question; open: boolean } | null>(null)
  const reply = useRef<((ok: boolean) => void) | null>(null)
  const answered = useCallback((ok: boolean) => {
    const r = reply.current
    reply.current = null
    setAsking((a) => a && { ...a, open: false })
    r?.(ok)
  }, [])
  const askFirst = useCallback(
    (q: Question) =>
      new Promise<boolean>((resolve) => {
        reply.current?.(false)
        reply.current = resolve
        setAsking({ q, open: true })
      }),
    [],
  )
  // A page that goes, or turns to another organization, answers no.
  useEffect(() => () => answered(false), [organization, answered])

  // A feature in use is switched off only after its preview and a second confirmation. The question is the page's, not
  // the row's, so a row drawn anew while it is open changes nothing; it is answered by the dialog (done or canceled),
  // or as canceled when the page goes.
  const answer = useRef<((ok: boolean) => void) | null>(null)
  const settle = useCallback((ok: boolean) => {
    const a = answer.current
    answer.current = null
    a?.(ok)
  }, [])
  const capability = useCapabilityConfirm(
    () => settle(true),
    () => settle(false),
  )
  const ask = useRef(capability.ask)
  const withdraw = useRef(capability.withdraw)
  useEffect(() => {
    ask.current = capability.ask
    withdraw.current = capability.withdraw
  })
  // Goes up when the page goes, or turns to another organization.
  const turn = useRef(0)
  useEffect(
    () => () => {
      turn.current++
      withdraw.current()
    },
    [organization],
  )
  const confirmChange = useCallback(
    (change: RowChange) =>
      new Promise<boolean>((resolve) => {
        settle(false)
        answer.current = resolve
        ask.current({
          key: change.key,
          tenant: change.tenant,
          send: (c) => send.current({ ...change, confirm: c }),
        })
      }),
    [settle],
  )

  const register = useCallback((id: string, row: Registered) => {
    rows.current.set(id, row)
    return () => {
      if (rows.current.get(id) === row) rows.current.delete(id)
      setChangedSet((prev) => {
        if (!prev.has(id)) return prev
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }, [])
  const setChanged = useCallback((id: string, on: boolean) => {
    setChangedSet((prev) => {
      if (prev.has(id) === on) return prev
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const save = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    const at = turn.current
    try {
      const done: string[] = []
      const failed: string[] = []
      const asks: [string, RowChange][] = []
      let affected = 0
      // What every changed row comes to, taken before the first request: a request moves what the others show (a row
      // may be drawn anew with the server's new values), and what is sent is what was there when Save was pressed. A
      // form that is changed in several parts is one job under all their ids.
      type Job = {
        ids: string[]
        change?: RowChange
        run?: () => Promise<boolean>
        after?: string
        question?: Question | null
      }
      const jobs: Job[] = []
      const ofBlock = new Map<Registered, Job>()
      for (const id of inPageOrder(now.current)) {
        const row = rows.current.get(id)
        if (!row) continue
        if ('change' in row) jobs.push({ ids: [id], change: row.change(), after: row.after?.(), question: row.ask?.() })
        else {
          const known = ofBlock.get(row)
          if (known) known.ids.push(id)
          else {
            const job: Job = { ids: [id], run: row.prepare() }
            ofBlock.set(row, job)
            jobs.push(job)
          }
        }
      }
      // An entry that depends on another goes after it, wherever the page draws the two: whether it is sent is decided
      // by how the other one went.
      for (const job of [...jobs]) {
        if (!job.after) continue
        const target = jobs.findIndex((j) => j.ids.includes(job.after!))
        const at = jobs.indexOf(job)
        if (target > at) {
          jobs.splice(at, 1)
          jobs.splice(target, 0, job)
        }
      }
      const saved = (id: string, n?: number) => {
        store.setEdit(id, undefined)
        store.setMessage(id, { tone: 'info', text: n ? ts.affected(n) : ts.saved })
        done.push(id)
      }
      // One request at a time, in the order of the page: easy to follow, and a failure stops nothing else.
      for (const job of jobs) {
        if (job.run) {
          for (const id of job.ids) store.setMessage(id, null)
          if (await job.run()) {
            for (const id of job.ids) store.setEdit(id, undefined)
            done.push(...job.ids)
          } else failed.push(...job.ids)
          continue
        }
        const id = job.ids[0]
        const change = job.change!
        store.setMessage(id, null)
        // What this one depends on did not go through: sending it alone would leave things worse than before.
        if (job.after && failed.includes(job.after)) {
          store.setMessage(id, { tone: 'error', text: ts.skippedAfter })
          failed.push(id)
          continue
        }
        if (job.question && !((await askFirst(job.question)) && turn.current === at)) continue
        try {
          const r = await send.current(change)
          saved(id, r.affected)
          affected += r.affected ?? 0
        } catch (e) {
          // A refusal for want of the confirmation of a feature switched off is not shown yet: the page asks once the
          // others are done.
          if (needsCapabilityConfirm(e)) asks.push([id, change])
          else {
            store.setMessage(id, { tone: 'error', text: settingError(e, change.key) })
            failed.push(id)
          }
        }
      }
      // A feature in use asks for its confirmation, one at a time, once the rest is saved.
      for (const [id, change] of asks) {
        if (turn.current === at && (await confirmChange(change))) saved(id)
        else failed.push(id)
      }
      const attention = failed.length
      if (done.length > 0 || attention > 0) {
        const note = affected > 0 ? ts.affected(affected) : undefined
        if (attention === 0) toast.success(ts.savedCount(done.length), { description: note })
        else toast.error(ts.savedSome(done.length, attention), { description: note })
      }
      const first = inPageOrder(failed)[0]
      if (first) {
        // After the rows are drawn again: bring the first one that needs attention into view.
        const find = () =>
          [...document.querySelectorAll<HTMLElement>('[data-setting-id]')].find((x) => x.dataset.settingId === first)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const el = find()
            el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
            el?.focus({ preventScroll: true })
          }),
        )
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }, [store, confirmChange, askFirst])

  const reset = useCallback((id: string) => store.clear((x) => x === id), [store])
  const discard = useCallback(() => {
    store.clear(() => true)
    for (const row of new Set(rows.current.values())) if ('prepare' in row) row.discard?.()
  }, [store])
  const forget = useCallback((prefix: string) => store.clear((x) => x.startsWith(prefix)), [store])
  const { ask: askToLeave, question } = useQuestion(changed.size > 0)
  const mayLeave = useCallback(
    async () => now.current.size === 0 || (await askToLeave(lossOf(now.current.size))),
    [askToLeave],
  )

  const value = useMemo<Draft>(
    () => ({ changed, saving, store, register, setChanged, save, discard, reset, forget, mayLeave }),
    [changed, saving, store, register, setChanged, save, discard, reset, forget, mayLeave],
  )
  return (
    <DraftContext.Provider value={value}>
      <div className={className} data-slot={slot}>
        {children}
        {capability.dialog}
        {question}
        <AlertDialog open={asking?.open ?? false} onOpenChange={(open) => !open && answered(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{asking?.q.title}</AlertDialogTitle>
              <AlertDialogDescription>{asking?.q.text}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tsh.cancel}</AlertDialogCancel>
              <Button type="button" onClick={() => answered(true)}>
                {asking?.q.confirm}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <SaveBar count={changed.size} saving={saving} onSave={() => void save()} onDiscard={discard} />
      </div>
      <LeaveGuard count={changed.size} />
    </DraftContext.Provider>
  )
}

const EMPTY = {}
const noStore = () => () => {}

// What is typed in a row and what the row says, kept by the page's draft under the row's id; a row that stands on its
// own keeps them itself. An edit holds only what differs from the server (the row decides what that is): an empty one
// is the server's values.
export function useRowEdit<E extends object>(id: string) {
  const draft = useSettingsDraft()
  const store = draft?.store
  const [ownEdit, setOwnEdit] = useState<E>(EMPTY as E)
  const [ownMessage, setOwnMessage] = useState<RowMessage | null>(null)
  const kept = useSyncExternalStore(store?.subscribe ?? noStore, () => store?.edit(id))
  const keptMessage = useSyncExternalStore(store?.subscribe ?? noStore, () => store?.message(id) ?? null)
  const edit = (store ? (kept ?? EMPTY) : ownEdit) as E
  const update = (f: (e: E) => E) => {
    if (store) store.setEdit(id, f((store.edit(id) ?? EMPTY) as E))
    else setOwnEdit(f)
  }
  const setMessage = (m: RowMessage | null) => (store ? store.setMessage(id, m) : setOwnMessage(m))
  return {
    edit,
    update,
    message: store ? keptMessage : ownMessage,
    setMessage,
    // Back to the server's values; `all` also drops what the row said.
    clear: (all = true) => {
      update(() => EMPTY as E)
      if (all) setMessage(null)
    },
  }
}

// A row's side of the draft: it reports whether it is changed, and gives the page the request its change comes to.
// Returns whether the page owns the saving (otherwise the row shows a Save button of its own), and whether it is being
// saved.
export function useDraftRow(
  id: string,
  changed: boolean,
  change: () => RowChange,
  after?: string | (() => string | undefined),
  ask?: () => Question | null,
) {
  const draft = useSettingsDraft()
  const latest = useRef(change)
  const latestAfter = useRef(after)
  const latestAsk = useRef(ask)
  useEffect(() => {
    latest.current = change
    latestAfter.current = after
    latestAsk.current = ask
  })
  const register = draft?.register
  const setChanged = draft?.setChanged
  // The page asks whatever the row is now, not what it was when it registered.
  const stable = useMemo<DraftRow>(
    () => ({
      change: () => latest.current(),
      // Asked for when Save is pressed: what another line has typed by then.
      after: () => (typeof latestAfter.current === 'function' ? latestAfter.current() : latestAfter.current),
      ask: () => latestAsk.current?.() ?? null,
    }),
    [],
  )
  useEffect(() => register?.(id, stable), [register, id, stable])
  useEffect(() => {
    setChanged?.(id, changed)
  }, [setChanged, id, changed])
  return { managed: draft !== null, saving: draft?.saving ?? false }
}

// A form that is not a row of settings (a mail server, a storage policy) joins the page's draft: it says which of its
// parts are changed (`changed`: ids under the form's own prefix, one per part the person would want counted), and gives
// the page what sends it. It is known to the page only while it is changed. Returns whether the page owns the saving,
// and whether the page is saving.
export function useDraftBlock(changed: readonly string[], prepare: DraftBlock['prepare'], discard?: () => void) {
  const draft = useSettingsDraft()
  const latest = useRef({ prepare, discard })
  useEffect(() => {
    latest.current = { prepare, discard }
  })
  const block = useMemo<DraftBlock>(
    () => ({ prepare: () => latest.current.prepare(), discard: () => latest.current.discard?.() }),
    [],
  )
  const register = draft?.register
  const setChanged = draft?.setChanged
  const key = changed.join('\n')
  useEffect(() => {
    if (!register || !setChanged || key === '') return
    const offs = key.split('\n').map((id) => {
      const off = register(id, block)
      setChanged(id, true)
      return off
    })
    return () => offs.forEach((off) => off())
  }, [register, setChanged, key, block])
  return { managed: draft !== null, saving: draft?.saving ?? false }
}

// What a form says under a part of it after a save that was refused, kept by the page's draft under the part's id.
export function useBlockMessage(id: string) {
  const { message, setMessage } = useRowEdit<object>(id)
  return [message, setMessage] as const
}

// A form's values: the server's (`initial`), and what is typed over them. Only a field that differs from the server is
// kept, and one the server has come to is dropped, so a change that is the server's again is no change.
export function useFormValues<V extends object>(initial: V) {
  const [edit, setEdit] = useState<Partial<V>>({})
  const differs = (e: Partial<V>) =>
    (Object.keys(e) as (keyof V)[]).filter((k) => JSON.stringify(e[k]) !== JSON.stringify(initial[k]))
  const values = { ...initial, ...edit } as V
  // A change the server has come to (another administrator saved the same, or this page's own save) is dropped: kept, it
  // would come back as a change once the server moves on. Noticed while drawing, as React advises for a state that
  // follows a prop.
  const serverNow = JSON.stringify(initial)
  const [seen, setSeen] = useState(serverNow)
  if (seen !== serverNow) {
    setSeen(serverNow)
    const keep = differs(edit)
    if (keep.length !== Object.keys(edit).length)
      setEdit(Object.fromEntries(keep.map((k) => [k, edit[k]])) as Partial<V>)
  }
  return {
    values,
    // The fields that differ from the server.
    changed: differs(edit),
    set: (patch: Partial<V>) =>
      setEdit((e) => {
        const next = { ...e, ...patch }
        const keep = differs(next)
        return Object.fromEntries(keep.map((k) => [k, next[k]])) as Partial<V>
      }),
    reset: () => setEdit({}),
    // Forgets what was typed in these fields (what the server took of it is the server's now).
    drop: (fields: readonly (keyof V)[]) =>
      setEdit(
        (e) => Object.fromEntries(Object.entries(e).filter(([k]) => !fields.includes(k as keyof V))) as Partial<V>,
      ),
  }
}
