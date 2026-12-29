// What another app shared with this one (docs/design/apps.md §7.11): saved by itself where the person has seen it and
// pressed Save, else in a box of its own, one item after the other. The quick note's own text is never touched.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, onNextPerson, onSignedOut } from '@/api/client'
import { connection } from '@/api/exchange'
import { invalidateListings, keys, useSession, useSpaces } from '@/api/hooks'
import { tsi } from '@/i18n/sharedIn'
import { actingPersonId } from '@/lib/currentPerson'
import {
  dropShared,
  forgetShared,
  leftBox,
  listFor,
  onSharingHeld,
  setJournal,
  sharedBox,
  sharingHeld,
} from '@/lib/sharedBox'
import { appDeps, goesByItself, readJournal, saveShared, SHARED_KEY, type Outcome, type Saved } from '@/lib/sharedSaver'
import { targetsFor, type Places } from '@/lib/shareTo'
import {
  listShared,
  onShareWaiting,
  receivesShared,
  setShareTargets,
  takesShareTargets,
  type SharedItem,
} from '@/lib/shell'
import { spaceUrls } from '@/lib/urls'
import { viewAsId } from '@/lib/viewAs'
import { SharedBoxDialog, type Sending } from './SharedBoxDialog'
import { SharedContext } from './sharedContext'
import { useTenant } from './TenantProvider'
export { useShared } from './sharedContext'

const DROP_FILE_MAX = 100 << 20
interface Shown {
  queue: string[]
  at: number
}
const after = (s: Shown): Shown | null => (s.at + 1 < s.queue.length ? { ...s, at: s.at + 1 } : null)

// In milliseconds: how long until a sending that got no answer is tried again, twice as long each time.
export const sharedPace = { first: 30_000, longest: 5 * 60_000 }

const anotherDialog = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null

export function SharedNoteProvider({ children }: { children: ReactNode }) {
  const { emergency } = useTenant()
  // Nothing is asked where nothing can be shared to the app, in a view as a person, or with an emergency proof.
  if (!receivesShared() || viewAsId() !== null || emergency !== null) return children
  return <Receiving>{children}</Receiving>
}

function Receiving({ children }: { children: ReactNode }) {
  const session = useSession().data
  const active = !!session
  // (A place without accounts has no person.)
  const person = session?.user?.id ?? null
  const accounts = session?.mode === 'accounts' && !!session.user
  const qc = useQueryClient()
  const navigate = useNavigate()

  const spaces = useSpaces().data?.spaces
  const meta = useQuery({
    queryKey: ['meta'],
    queryFn: ({ signal }) => api.meta(signal),
    staleTime: Infinity,
    enabled: active,
  })
  const box = useSyncExternalStore(sharedBox.subscribe, sharedBox.get)
  const items = useMemo(() => (active && box.person === person ? box.items : []), [active, box, person])
  const some = items.length > 0
  // What the drop area says of itself, asked once there is something to put there, or a sheet to tell of it.
  const drop = useQuery({
    queryKey: ['share', 'drop', person],
    queryFn: ({ signal }) => api.drop(undefined, signal),
    enabled: active && accounts && (some || takesShareTargets()),
    staleTime: 60_000,
    retry: false,
  })
  const [refusedDrop, setRefusedDrop] = useState<string | null>(null)
  const noDrop = !accounts || refusedDrop === person || (drop.error instanceof ApiError && drop.error.status === 403)
  const places = useMemo<Places | null>(() => {
    if (!spaces) return null
    const known = drop.data
    return {
      drop: noDrop
        ? null
        : {
            maxFile: known?.usage.maxFileBytes ?? DROP_FILE_MAX,
            ...(known && { days: known.expiryDays, room: Math.max(0, known.usage.maxBytes - known.usage.bytes) }),
          },
      spaces,
      maxFile: meta.data?.maxUpload,
    }
  }, [spaces, drop.data, noDrop, meta.data])
  const now = useRef(places)
  useEffect(() => {
    now.current = places
  }, [places])
  // Whether the drop area has answered, or cannot be asked: a choice is made by what it says.
  const settled = places !== null && (noDrop || !accounts || !drop.isLoading)

  // --- the list ---
  const relist = useCallback(() => void listFor(person), [person])
  // Items that wait for the connection, or for the time the server named.
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set())
  const again = useRef({ timer: 0 as ReturnType<typeof setTimeout> | 0, wait: 0 })
  const retry = useCallback(() => {
    clearTimeout(again.current.timer)
    setWaiting(new Set())
  }, [])
  const pause = useCallback(
    (id: string, seconds?: number) => {
      setWaiting((ids) => new Set(ids).add(id))
      clearTimeout(again.current.timer)
      const wait = again.current.wait || sharedPace.first
      again.current.timer = setTimeout(
        () => {
          again.current.wait = Math.min(wait * 2, sharedPace.longest)
          retry()
        },
        seconds !== undefined ? seconds * 1000 : wait,
      )
    },
    [retry],
  )
  // Items whose journal the device has no room for: they go on when Save is pressed, or at the next start.
  const [full, setFull] = useState<ReadonlySet<string>>(new Set())
  const byItself = (item: SharedItem) => !full.has(item.id) && goesByItself(item, readJournal(item.id))
  useEffect(() => {
    if (!active) return
    relist()
    // A journal goes only once the shell has its item no longer. Where another window took it away, the item leaves the
    // list here before anything reads it as new.
    const gone = (e: StorageEvent) => {
      if (e.newValue !== null || !e.key?.startsWith(SHARED_KEY)) return
      leftBox(e.key.slice(SHARED_KEY.length))
      relist()
    }
    window.addEventListener('storage', gone)
    const off = [
      () => window.removeEventListener('storage', gone),
      onShareWaiting(() => {
        relist()
        retry()
      }),
      connection.onBack(() => {
        relist()
        retry()
      }),
    ]
    return () => off.forEach((fn) => fn?.())
  }, [active, relist, retry])
  useEffect(() => {
    const timer = again.current
    const off = [onNextPerson(forgetShared), onSignedOut(forgetShared)]
    return () => {
      clearTimeout(timer.timer)
      off.forEach((fn) => fn())
    }
  }, [])

  // --- the box ---
  const [shown, setShown] = useState<Shown | null>(null)
  const openId = shown?.queue[shown.at] ?? null

  // --- saving ---
  const running = useRef<{ id: string; stop: AbortController } | null>(null)
  const [sending, setSending] = useState<Sending | null>(null)
  const reached = useRef<Saved[]>([])
  // Saved, and the shell has not taken the word: it is told again, the person is not.
  const told = useRef(new Set<string>())

  const hold = useCallback((id: string) => {
    running.current?.stop.abort()
    try {
      setJournal(id, (j) => ({ ...j, go: false, why: { is: 'held' } }))
    } catch {
      setFull((ids) => new Set(ids).add(id))
    }
  }, [])

  const tell = useCallback(
    (saved: Saved[]) => {
      if (!saved.length) return
      if (saved.length > 1) return void toast.success(tsi.several(saved.length))
      const [{ to, page }] = saved
      const open = () => void navigate(to.kind === 'drop' ? '/drop' : spaceUrls(to.space).page(page!))
      const words =
        to.kind === 'drop'
          ? tsi.added
          : to.folder === undefined
            ? tsi.savedInbox
            : tsi.savedTo(to.folder || (now.current?.spaces.find((s) => s.id === to.space)?.name ?? ''))
      toast.success(words, { action: { label: tsi.open, onClick: open } })
    },
    [navigate],
  )

  const run = useCallback(
    async (item: SharedItem): Promise<Outcome> => {
      const stop = new AbortController()
      running.current = { id: item.id, stop }
      const off = onSharingHeld(() => stop.abort())
      setSending({ id: item.id, at: 0, of: 0, fraction: 0 })
      try {
        const deps = appDeps(
          () => now.current!,
          () => actingPersonId() !== person || sharingHeld(),
        )
        const { remove } = deps
        deps.remove = (id) => {
          remove(id)
          leftBox(id)
        }
        const work = async (): Promise<Outcome> => {
          // As it is now: another window may have finished it since it was listed.
          const listed = await listShared()
          const now = listed?.find((x) => x.id === item.id)
          if (!now) return { state: listed ? 'stopped' : 'wait' }
          return saveShared(now, deps, {
            signal: stop.signal,
            onProgress: (at, of, fraction) => setSending({ id: item.id, at, of, fraction }),
          })
        }
        // Another window of the app may be at it.
        const outcome: Outcome = navigator.locks
          ? await navigator.locks.request(`share/${item.id}`, { ifAvailable: true }, (lock) =>
              lock ? work() : Promise.resolve<Outcome>({ state: 'wait' }),
            )
          : await work()
        if (outcome.state === 'done') {
          if (told.current.has(item.id)) outcome.saved = []
          // (Its journal goes with it, once the shell has taken the word.)
          if (readJournal(item.id).done) {
            told.current.add(item.id)
            pause(item.id)
          } else again.current.wait = 0
          for (const { to } of outcome.saved)
            if (to.kind === 'drop') void qc.invalidateQueries({ queryKey: keys.drop })
            else void invalidateListings(qc, to.space)
          void qc.invalidateQueries({ queryKey: ['share', 'drop'] })
        }
        if (outcome.state === 'ask' && outcome.why.is === 'no_drop') setRefusedDrop(person)
        if (outcome.state === 'ask' && outcome.why.is === 'storage') setFull((ids) => new Set(ids).add(item.id))
        if (outcome.state === 'wait') pause(item.id, outcome.after)
        return outcome
      } finally {
        off()
        running.current = null
        setSending(null)
        await listFor(person)
        sharedBox.changed()
      }
    },
    [person, qc, pause],
  )

  // What goes by itself, one after the other, but the item whose box is open.
  const next = settled ? items.find((item) => item.id !== openId && !waiting.has(item.id) && byItself(item)) : undefined
  useEffect(() => {
    if (running.current || sharingHeld()) return
    if (!next) {
      tell(reached.current)
      reached.current = []
      return
    }
    const start = setTimeout(() => {
      if (running.current) return
      void run(next).then((outcome) => {
        if (outcome.state === 'done') reached.current.push(...outcome.saved)
        // (Nothing can be noted for the box to say later.)
        if (outcome.state === 'ask' && outcome.why.is === 'storage')
          toast.error(tsi.deviceFull, { id: 'shared-device-full' })
      })
    })
    return () => clearTimeout(start)
    // (`version` and `sending` say that one is over.)
  }, [next, box.version, sending, run, tell])

  // Shown while it goes, with the way to stop it.
  const auto = sending && sending.id !== openId ? sending : null
  const percent = auto && auto.of ? Math.round(((auto.at + auto.fraction) / auto.of) * 100) : null
  const autoId = auto?.id
  useEffect(() => {
    if (autoId === undefined) return
    return () => void toast.dismiss('shared-saving')
  }, [autoId])
  useEffect(() => {
    if (autoId === undefined || percent === null) return
    toast.loading(`${tsi.saving} ${percent}%`, {
      id: 'shared-saving',
      action: {
        label: tsi.stop,
        onClick: () => hold(autoId),
      },
    })
  }, [autoId, percent, hold])

  // --- opening it ---
  const fresh = settled
    ? items.filter((item) => {
        const j = readJournal(item.id)
        return !j.done && !j.seen && !goesByItself(item, j) && !shown?.queue.includes(item.id)
      })
    : []
  const due = fresh.map((item) => item.id).join(' ')
  // With the box open, what comes joins its row.
  if (shown && due) setShown({ ...shown, queue: [...shown.queue, ...due.split(' ')] })
  const idle = shown === null
  useEffect(() => {
    if (!due || !idle) return
    // Another dialog, or a phone's drawer, is on screen: the box waits until it is over.
    const look = () => {
      if (anotherDialog()) return false
      setShown({ queue: due.split(' '), at: 0 })
      return true
    }
    const watch = new MutationObserver(() => look() && watch.disconnect())
    const start = setTimeout(() => {
      if (!look()) watch.observe(document.body, { childList: true, subtree: true })
    })
    return () => {
      clearTimeout(start)
      watch.disconnect()
    }
  }, [due, idle])
  const current = items.find((item) => item.id === openId)
  // It has opened by itself once.
  const currentId = current?.id
  useEffect(() => {
    if (currentId === undefined || readJournal(currentId).seen) return
    try {
      setJournal(currentId, (j) => ({ ...j, seen: true }))
    } catch {
      // No room: it opens again at the next start.
    }
  }, [currentId])
  const advance = useCallback(() => setShown((s) => s && after(s)), [])
  // Gone meanwhile (saved elsewhere, deleted): the next one.
  if (shown && box.person === person && !current) setShown(after(shown))

  // --- the sheet of a shell that chooses the destination itself ---
  const targets = active && places && settled && takesShareTargets() ? JSON.stringify(targetsFor(person, places)) : ''
  useEffect(() => {
    if (targets) void setShareTargets(JSON.parse(targets))
  }, [targets])

  // (What is saved, and only the shell is to be told of, is neither.)
  const unfinished = items.filter((item) => !readJournal(item.id).done)
  const unsaved = unfinished.filter((item) => !byItself(item)).map((item) => item.id)
  const wait = unfinished.filter((item) => waiting.has(item.id) && !unsaved.includes(item.id)).map((item) => item.id)
  const unsavedKey = unsaved.join(' ')
  const waitKey = wait.join(' ')
  const open = useCallback((ids: string[]) => ids.length && setShown({ queue: ids, at: 0 }), [])
  const value = useMemo(
    () => ({
      unsaved: unsavedKey ? unsavedKey.split(' ') : [],
      waiting: waitKey ? waitKey.split(' ') : [],
      open,
    }),
    [unsavedKey, waitKey, open],
  )

  return (
    <SharedContext value={value}>
      {children}
      {current && places && settled && (
        <SharedBoxDialog
          item={current}
          places={places}
          person={person}
          at={shown!.at}
          of={shown!.queue.length}
          sending={sending?.id === current.id ? sending : null}
          full={full.has(current.id)}
          busyElsewhere={!!sending && sending.id !== current.id}
          save={async () => {
            if (running.current) return
            setFull((ids) => new Set([...ids].filter((id) => id !== current.id)))
            const outcome = await run(current)
            // The box may be at the next one already: an item that is saved leaves the list, and the box goes on.
            const onward = () => setShown((s) => (s && s.queue[s.at] === current.id ? after(s) : s))
            if (outcome.state === 'done') {
              tell(outcome.saved)
              onward()
            } else if (outcome.state === 'wait') {
              toast(outcome.files ? tsi.serverFiles : tsi.offline)
              onward()
            }
          }}
          stop={() => hold(current.id)}
          onNext={advance}
          onDelete={() => void dropShared(current.id)}
          onOpenDrop={() => {
            setShown(null)
            void navigate('/drop')
          }}
        />
      )}
    </SharedContext>
  )
}
