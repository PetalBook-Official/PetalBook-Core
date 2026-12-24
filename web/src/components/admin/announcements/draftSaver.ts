// A draft that saves by itself: a moment after the last change, one request at a time, each with the revision it was
// made from. It outlives the page, so what was typed just before leaving is saved too, and what could not be saved is
// there when the page is opened again.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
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

export const SAVE_PAUSE = 800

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
    return keyOf(this.state.form) !== this.savedKey
  }

  private set(patch: Partial<DraftState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  edit = (change: (f: Form) => Form) => {
    this.set({ form: change(this.state.form) })
    if (this.state.status === 'conflict') return
    clearTimeout(this.timer)
    if (this.dirty) {
      if (this.state.status === 'saved') this.set({ status: 'saving' })
      this.timer = setTimeout(() => void this.flush(), SAVE_PAUSE)
    } else if (!this.running) this.set({ status: 'saved' })
  }

  // Saves what is not saved yet. The draft as the server has it then, or null when it could not be saved.
  flush = (): Promise<AdminAnnouncement | null> => {
    clearTimeout(this.timer)
    this.running ??= this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async run(): Promise<AdminAnnouncement | null> {
    if (this.state.status === 'conflict') return null
    while (this.dirty) {
      this.set({ status: 'saving' })
      const input = inputOf(this.state.form)
      try {
        const base = await announcementsApi.put(this.state.base.id, { ...input, rev: this.state.base.rev })
        this.savedKey = JSON.stringify(input)
        this.took(base)
      } catch (e) {
        const conflict = e instanceof ApiError && e.code === 'conflict'
        this.set({ status: conflict ? 'conflict' : 'failed' })
        // Sent or deleted by somebody else: the page shows what it is now.
        if (e instanceof ApiError && (e.code === 'announcement_state' || e.status === 404))
          void this.qc.invalidateQueries({ queryKey: announcementKeys.one(this.state.base.id) })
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
    this.set({ form, status: 'saved', version: this.state.version + 1 })
    this.took(base)
  }
  // Another version was read while nothing here waits to be saved.
  offer = (base: AdminAnnouncement) => {
    if (base.rev > this.state.base.rev && !this.dirty && !this.running) this.adopt(base)
  }
  // The draft is deleted: nothing of it is saved any more.
  drop = () => {
    clearTimeout(this.timer)
    this.savedKey = keyOf(this.state.form)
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

// The drafts whose page was left with something to save.
const left = new Map<string, DraftSaver>()

export function useDraft(loaded: AdminAnnouncement) {
  const qc = useQueryClient()
  const [saver] = useState(() => left.get(loaded.id) ?? new DraftSaver(loaded, qc))
  const state = useSyncExternalStore(saver.subscribe, saver.get)
  useEffect(() => saver.offer(loaded), [saver, loaded])
  useEffect(() => {
    const { id } = saver.get().base
    const closing = (e: BeforeUnloadEvent) => {
      if (!saver.dirty) return
      void saver.flush()
      e.preventDefault()
    }
    window.addEventListener('beforeunload', closing)
    return () => {
      window.removeEventListener('beforeunload', closing)
      if (!saver.dirty) return void left.delete(id)
      left.set(id, saver)
      void saver.flush().then((saved) => {
        if (saved) left.delete(id)
        else toast.error(tan.editor.saveFailed)
      })
    }
  }, [saver])
  return { ...state, saver }
}
