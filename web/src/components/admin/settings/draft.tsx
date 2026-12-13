import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router'
import { toast } from 'sonner'
import { tt } from '@/i18n/tenants'
import { SaveBar } from './SaveBar'

const ts = tt.settings

// What sending one changed row came to: it went through (`affected`: how many tenants' own values it overrode), the
// server refused it (the row shows why and keeps what was typed), or the server wants the feature's switching off
// confirmed first (asked once the others are done).
export type RowResult = { status: 'saved'; affected?: number } | { status: 'failed' } | { status: 'confirm' }

// What a row gives the page: how to send its change, how to ask for the confirmation it needs, and how to put back
// the server's value.
export interface DraftRow {
  send: () => Promise<RowResult>
  confirm: () => Promise<boolean>
  reset: () => void
}

interface Draft {
  // The rows with a change that is not sent yet.
  changed: ReadonlySet<string>
  saving: boolean
  register: (id: string, row: DraftRow) => () => void
  setChanged: (id: string, changed: boolean) => void
  save: () => Promise<void>
  discard: () => void
  reset: (id: string) => void
  // Whether the page may be left: true without changes, otherwise what the person answers to the question.
  mayLeave: () => boolean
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

// Closing the tab, and going elsewhere in the app, ask first while something is changed. The in-app check needs a data
// router (App's is one).
function LeaveGuard({ count }: { count: number }) {
  const router = useContext(UNSAFE_DataRouterContext)
  const left = useRef(count)
  useEffect(() => {
    left.current = count
  }, [count])
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (left.current === 0) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
  return router ? <BlockNavigation left={left} /> : null
}

function BlockNavigation({ left }: { left: { current: number } }) {
  const blocker = useBlocker(() => left.current > 0)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(ts.leaveUnsaved(left.current))) blocker.proceed()
    else blocker.reset()
  }, [blocker, left])
  return null
}

// One page of settings saves as one: each row keeps what is typed in it, tells the page when it differs from the
// server, and sends its own request when the page's Save is pressed (there is no batch endpoint). The save bar, the
// leave check and the count of changes are the page's.
export function SettingsDraft({ children, className }: { children: ReactNode; className?: string }) {
  const rows = useRef(new Map<string, DraftRow>())
  const [changed, setChangedSet] = useState<ReadonlySet<string>>(() => new Set())
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const now = useRef(changed)
  useEffect(() => {
    now.current = changed
  }, [changed])

  const register = useCallback((id: string, row: DraftRow) => {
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
    try {
      const done: string[] = []
      const failed: string[] = []
      const asks: string[] = []
      let affected = 0
      // One request at a time, in the order of the page: easy to follow, and a failure stops nothing else.
      for (const id of inPageOrder(now.current)) {
        const r = await rows.current.get(id)?.send()
        if (!r) continue
        if (r.status === 'saved') {
          done.push(id)
          affected += r.affected ?? 0
        } else if (r.status === 'confirm') asks.push(id)
        else failed.push(id)
      }
      // A feature in use asks for its confirmation, one at a time, once the rest is saved. The row is looked up again:
      // it may have been drawn anew when the others were saved.
      for (const id of asks) {
        const ok = (await rows.current.get(id)?.confirm()) === true
        if (ok) done.push(id)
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
        requestAnimationFrame(() => {
          const el = [...document.querySelectorAll<HTMLElement>('[data-setting-id]')].find(
            (x) => x.dataset.settingId === first,
          )
          el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
          el?.focus({ preventScroll: true })
        })
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }, [])

  const reset = useCallback((id: string) => rows.current.get(id)?.reset(), [])
  const discard = useCallback(() => {
    for (const id of now.current) rows.current.get(id)?.reset()
  }, [])
  const mayLeave = useCallback(() => now.current.size === 0 || window.confirm(ts.leaveUnsaved(now.current.size)), [])

  const value = useMemo<Draft>(
    () => ({ changed, saving, register, setChanged, save, discard, reset, mayLeave }),
    [changed, saving, register, setChanged, save, discard, reset, mayLeave],
  )
  return (
    <DraftContext.Provider value={value}>
      <div className={className} data-slot="settings-draft">
        {children}
        <SaveBar count={changed.size} saving={saving} onSave={() => void save()} onDiscard={discard} />
      </div>
      <LeaveGuard count={changed.size} />
    </DraftContext.Provider>
  )
}

// A row's side of the draft: it reports whether it is changed, and answers the page's Save and Discard. Returns whether
// the page owns the saving (otherwise the row shows a Save button of its own), and whether it is being saved.
export function useDraftRow(id: string, changed: boolean, row: DraftRow) {
  const draft = useSettingsDraft()
  const latest = useRef(row)
  useEffect(() => {
    latest.current = row
  })
  const register = draft?.register
  const setChanged = draft?.setChanged
  // The page calls whatever the row is now, not what it was when it registered.
  const stable = useMemo<DraftRow>(
    () => ({
      send: () => latest.current.send(),
      confirm: () => latest.current.confirm(),
      reset: () => latest.current.reset(),
    }),
    [],
  )
  useEffect(() => register?.(id, stable), [register, id, stable])
  useEffect(() => {
    setChanged?.(id, changed)
  }, [setChanged, id, changed])
  return { managed: draft !== null, saving: draft?.saving ?? false, undo: () => draft?.reset(id) }
}
