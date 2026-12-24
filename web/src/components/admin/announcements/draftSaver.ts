// A draft that saves by itself: a moment after the last change, one request at a time, each with the revision it was
// made from. It outlives the page, so what was typed just before leaving is saved too. What could not be saved is tried
// again, on its page or not; until then the list marks it, and closing the app or signing out asks first.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { connection } from '@/api/exchange'
import {
  announcementKeys,
  announcementsApi,
  type AdminAnnouncement,
  type AnnouncementColor,
  type AnnouncementConditions,
  type AnnouncementInput,
  type AnnouncementKind,
  type AnnouncementText,
} from '@/api/announcements'
import { barOf, daysOfKind } from '@/components/announcements/levels'
import { tan } from '@/i18n/announcements'
import { tt } from '@/i18n/tenants'
import { onForget } from '@/lib/kept'
import { onMayLeave } from '@/lib/leaving'

export const SAVE_PAUSE = 800
// A save that did not arrive is tried again after these; the last one repeats.
const AGAIN = [5_000, 15_000, 60_000, 300_000]
// Only what another try can change: no answer, or a fault of the server's own.
const passes = (e: unknown) =>
  e instanceof ApiError && (!!e.lost || e.status === 408 || e.status === 429 || e.status >= 500)

export interface Form {
  kind: AnnouncementKind
  color: AnnouncementColor
  bar: boolean
  days: number
  lang: string
  texts: Record<string, AnnouncementText>
  // null: the server cannot read them. They stay as they are until others are set.
  conditions: AnnouncementConditions | null
  // The bar and the days the person set, which a change of the level leaves as they are.
  own: { bar?: boolean; days?: number }
}

const formOf = (a: AdminAnnouncement): Form => ({
  kind: a.kind,
  color: a.color,
  bar: a.bar,
  days: a.barDays,
  lang: a.lang,
  texts: a.texts,
  conditions: a.conditions,
  own: {
    bar: a.kind !== 'urgent' && a.bar !== barOf(a.kind) ? a.bar : undefined,
    days: a.barDays !== daysOfKind(a.kind) ? a.barDays : undefined,
  },
})

const inputOf = (f: Form): AnnouncementInput => ({
  kind: f.kind,
  color: f.color,
  audience: 'all',
  bar: f.kind === 'urgent' || f.bar,
  barDays: f.days,
  mail: false,
  lang: f.lang,
  texts: Object.fromEntries(Object.entries(f.texts).filter(([, t]) => t.title || t.body)),
  ...(f.conditions ? { conditions: f.conditions } : {}),
})
const keyOf = (f: Form) => JSON.stringify(inputOf(f))

export interface DraftState {
  // The draft as the server has it.
  base: AdminAnnouncement
  form: Form
  // `failed`: it could not be saved. `conflict`: somebody else saved it meanwhile, and nothing is saved until the
  // person says whose version stays.
  status: 'saved' | 'saving' | 'failed' | 'conflict'
  // Goes up when the form was replaced by another version: what holds a text of its own begins again.
  version: number
}

class DraftSaver {
  private listeners = new Set<() => void>()
  private state: DraftState
  // What the server has, as it was sent.
  private savedKey: string
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<AdminAnnouncement | null> | null = null
  // What was sent and got no answer: it may have been saved, so it is sent again as it was before anything newer.
  private unanswered: AnnouncementInput | null = null
  private tries = 0
  // It waits to be tried again.
  waiting = false
  // The draft was deleted or sent, so nothing of it can be saved any more.
  gone = false
  // Its page is open.
  open = false
  // Ends what watches it since its page was left.
  unwatch: (() => void) | undefined

  private qc: QueryClient

  constructor(base: AdminAnnouncement, qc: QueryClient) {
    this.qc = qc
    const form = formOf(base)
    this.state = { base, form, status: 'saved', version: 0 }
    this.savedKey = keyOf(form)
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }
  get = () => this.state
  get dirty() {
    return this.unanswered !== null || keyOf(this.state.form) !== this.savedKey
  }

  private set(patch: Partial<DraftState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  edit = (change: (f: Form) => Form) => {
    this.set({ form: change(this.state.form) })
    // Written in again: it is somebody's once more.
    if (this.dropped) {
      this.dropped = false
      hold(this.state.base.id, this)
    }
    if (this.state.status === 'conflict') return
    clearTimeout(this.timer)
    if (this.dirty) {
      if (this.state.status === 'saved') this.set({ status: 'saving' })
      this.timer = setTimeout(() => void this.flush(), SAVE_PAUSE)
    } else if (!this.running) this.set({ status: 'saved' })
  }

  // Saves what is not saved yet. The draft as the server has it then, or null when it could not be saved.
  // `quiet`: nobody asked for it, so a failed state stays on the screen until it is saved.
  flush = (quiet = false): Promise<AdminAnnouncement | null> => {
    clearTimeout(this.timer)
    this.running ??= this.run(quiet).finally(() => {
      this.running = null
    })
    return this.running
  }

  // The connection may be back.
  retry = () => {
    if (!this.waiting) return
    this.tries = 0
    void this.flush(true)
  }

  private async run(quiet: boolean): Promise<AdminAnnouncement | null> {
    if (this.dropped || this.state.status === 'conflict') return null
    while (this.dirty) {
      if (!quiet) this.set({ status: 'saving' })
      const input = this.unanswered ?? inputOf(this.state.form)
      try {
        const base = await announcementsApi.put(this.state.base.id, { ...input, rev: this.state.base.rev })
        if (this.dropped) return null
        this.savedKey = JSON.stringify(input)
        this.unanswered = null
        this.waiting = false
        this.tries = 0
        this.took(base)
      } catch (e) {
        if (this.dropped) return null
        const refused = e instanceof ApiError ? e : undefined
        this.unanswered = refused?.lost === 'unknown' ? input : null
        this.waiting = passes(e)
        // Sent or deleted by somebody else: the page shows what it is now.
        this.gone = refused?.code === 'announcement_state' || refused?.status === 404
        this.set({ status: refused?.code === 'conflict' ? 'conflict' : 'failed' })
        if (this.gone) void this.qc.invalidateQueries({ queryKey: announcementKeys.one(this.state.base.id) })
        if (this.waiting) {
          const pause = AGAIN[Math.min(this.tries++, AGAIN.length - 1)]!
          this.timer = setTimeout(() => void this.flush(true), Math.max(pause, (refused?.waits ?? 0) * 1000))
        }
        return null
      }
    }
    this.set({ status: 'saved' })
    return this.state.base
  }

  private took(base: AdminAnnouncement) {
    this.set({ base })
    this.qc.setQueryData(announcementKeys.one(base.id), base)
    void this.qc.invalidateQueries({ queryKey: announcementKeys.lists })
  }

  // Shows the version of the server in place of this one.
  adopt = (base: AdminAnnouncement) => {
    clearTimeout(this.timer)
    const form = formOf(base)
    this.savedKey = keyOf(form)
    this.unanswered = null
    this.waiting = false
    this.set({ form, status: 'saved', version: this.state.version + 1 })
    this.took(base)
  }
  // Another version was read while nothing here waits to be saved.
  offer = (base: AdminAnnouncement) => {
    if (base.rev > this.state.base.rev && !this.dirty && !this.running) this.adopt(base)
  }
  // The draft is deleted, or another person signs in: nothing of it is saved any more.
  private dropped = false
  drop = () => {
    clearTimeout(this.timer)
    this.unwatch?.()
    this.dropped = true
    this.waiting = false
    this.unanswered = null
    this.savedKey = keyOf(this.state.form)
    this.set({ status: 'saved' })
  }
  load = async () => this.adopt(await announcementsApi.get(this.state.base.id))
  // Saves this version over the one somebody else saved.
  overwrite = async () => {
    const theirs = await announcementsApi.get(this.state.base.id)
    this.savedKey = keyOf(formOf(theirs))
    this.set({ base: theirs, status: 'saving' })
    return this.flush()
  }
}

// The drafts whose page is open, and those whose page was left with something to save.
const held = new Map<string, DraftSaver>()
const heldListeners = new Set<() => void>()
const heldChanged = () => heldListeners.forEach((l) => l())
const unsavedNow = () => [...held.values()].filter((s) => s.dirty)

// Closing the app and signing out ask first while something is not saved. Moving to another page does not: the changes
// are kept, and saved from there.
let agreed = false
const closing = (e: BeforeUnloadEvent) => {
  const unsaved = unsavedNow()
  if (!unsaved.length || agreed) return
  for (const s of unsaved) void s.flush(true)
  e.preventDefault()
}
const retryAll = () => held.forEach((s) => s.retry())
let unguard: (() => void) | undefined
function guard() {
  if (!held.size) {
    unguard?.()
    unguard = undefined
  } else if (!unguard) {
    agreed = false
    window.addEventListener('beforeunload', closing)
    window.addEventListener('online', retryAll)
    const offBack = connection.onBack(retryAll)
    const offLeave = onMayLeave(
      () => {
        const n = unsavedNow().length
        return n === 0 || (agreed = window.confirm(tt.settings.leaveUnsaved(n)))
      },
      () => (agreed = false),
    )
    unguard = () => {
      window.removeEventListener('beforeunload', closing)
      window.removeEventListener('online', retryAll)
      offBack()
      offLeave()
    }
  }
}
// Its page is open.
function hold(id: string, saver: DraftSaver) {
  saver.unwatch?.()
  saver.open = true
  held.set(id, saver)
  guard()
  heldChanged()
}
function release(id: string) {
  held.delete(id)
  guard()
  heldChanged()
}

export function dropDraft(id: string) {
  held.get(id)?.drop()
  release(id)
}
// What was typed is not the next person's.
onForget(() => [...held.keys()].forEach(dropDraft))

// The page of a draft is left: what is not saved yet goes on being saved, and what comes of it is said once.
function left(id: string, saver: DraftSaver) {
  saver.open = false
  if (!saver.dirty) return release(id)
  let told = false
  const look = () => {
    const { status } = saver.get()
    if (!saver.dirty) {
      saver.unwatch?.()
      release(id)
      if (told) toast.success(tan.editor.leftSaved)
    } else if (saver.gone) {
      dropDraft(id)
      toast.error(tan.editor.gone)
    } else if (!told && (status === 'failed' || status === 'conflict')) {
      told = true
      toast.error(saver.waiting ? tan.editor.leftWaiting : tan.editor.leftOpen)
    }
    heldChanged()
  }
  const off = saver.subscribe(look)
  saver.unwatch = () => {
    off()
    saver.unwatch = undefined
  }
  void saver.flush()
  look()
}

const unsavedIds = () =>
  [...held]
    .filter(([, s]) => !s.open && s.dirty && s.get().status !== 'saving')
    .map(([id]) => id)
    .join(' ')
// The drafts that were left and could not be saved yet.
export function useUnsavedDrafts(): string[] {
  const ids = useSyncExternalStore(
    (l) => {
      heldListeners.add(l)
      return () => void heldListeners.delete(l)
    },
    unsavedIds,
    unsavedIds,
  )
  return ids ? ids.split(' ') : []
}

export function useDraft(loaded: AdminAnnouncement) {
  const qc = useQueryClient()
  const [saver] = useState(() => held.get(loaded.id) ?? new DraftSaver(loaded, qc))
  const state = useSyncExternalStore(saver.subscribe, saver.get)
  useEffect(() => saver.offer(loaded), [saver, loaded])
  useEffect(() => {
    const { id } = saver.get().base
    hold(id, saver)
    // One that was forgotten or deleted while its page was open is no longer held.
    return () => void (held.get(id) === saver && left(id, saver))
  }, [saver])
  return { ...state, saver }
}
