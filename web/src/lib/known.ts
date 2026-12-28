// Whether something is there that depends on a switch of the site or an organization, on a role or a permission, on what
// the server or the shell can do, or on the state of the account (docs/design/editor-and-frontend.md §8.2). The answer has
// three states, and `unknown` is not `on`: nothing is shown first and taken away again.
//
// The last answer is remembered by person and by place, and is used until the server's is in, so that what was there is
// there at once the next time. It decides what is drawn and nothing else: what is not allowed any more the server refuses,
// and what leads elsewhere or says that a page is not there waits for the server's own answer (`useToldFeature`).
//
// Only switches are kept, as true and false: no name, address or content. They go at a sign-out with all that is the
// person's (lib/leftBehind) and when another person's are written; a view as somebody has none, nor has a place without an
// account.

import { useEffect, useState, type RefObject } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/api/hooks'
import { currentTenantId, HOME_TENANT } from './currentTenant'
import { isLost } from './failure'
import { lastingStorage } from './lastingStorage'
import { isLeaving } from './leftBehind'
import { tenantOfClient } from './tenantClient'
import { viewAsId } from './viewAs'

export type Known = 'unknown' | 'on' | 'off'

export const known = (answer: boolean | undefined): Known => (answer === undefined ? 'unknown' : answer ? 'on' : 'off')
export const isOn = (k: Known): boolean => k === 'on'
export const isKnown = (k: Known): boolean => k !== 'unknown'

const PREFIX = 'pb.known.'
// The places kept for a person: the organizations and the spaces used last.
const MOST = 60

type Switches = Record<string, boolean>
type Places = Record<string, Switches>

let read: { key: string; raw: string | null; places: Places } | null = null
function placesOf(who: string): Places {
  if (viewAsId() !== null) return {}
  const key = PREFIX + who
  try {
    const raw = lastingStorage()?.getItem(key) ?? null
    if (read?.key === key && read.raw === raw) return read.places
    const places: Places = {}
    for (const [place, answers] of Object.entries((JSON.parse(raw ?? '{}') ?? {}) as Record<string, unknown>))
      if (answers && typeof answers === 'object')
        places[place] = Object.fromEntries(Object.entries(answers).filter(([, v]) => typeof v === 'boolean'))
    read = { key, raw, places }
    return places
  } catch {
    return {}
  }
}

const NONE: Switches = {}
/** The last answers `who` had in a place. */
export const recall = (who: string, place: string): Switches => placesOf(who)[place] ?? NONE

/** The answers of the server for `who` in a place; those that are not in are left as they are. */
export function remember(who: string, place: string, answers: Record<string, boolean | undefined>): void {
  if (viewAsId() !== null || isLeaving()) return
  const now = recall(who, place)
  const news = Object.entries(answers).filter((x): x is [string, boolean] => x[1] !== undefined && now[x[0]] !== x[1])
  if (news.length === 0) return
  const { [place]: _old, ...others } = placesOf(who)
  void _old
  const places = [...Object.entries(others), [place, { ...now, ...Object.fromEntries(news) }] as const].slice(-MOST)
  try {
    const storage = lastingStorage()
    if (!storage) return
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '')
    for (const key of keys) if (key.startsWith(PREFIX) && key !== PREFIX + who) storage.removeItem(key)
    storage.setItem(PREFIX + who, JSON.stringify(Object.fromEntries(places)))
  } catch {
    // No room: it is not known at the next start.
  }
}

/** The organization that answers are for: the one the tab acts in. */
export function useOrgPlace(): string {
  const of = tenantOfClient(useQueryClient())
  const user = useSession().data?.user
  return of ?? currentTenantId() ?? user?.current ?? HOME_TENANT
}
/** What is the same in every organization. */
export const SITE_PLACE = 'site'
/** A space, in the organization it is used in. */
export const spacePlace = (org: string, space: string): string => `${org}/${space}`

/**
 * Several answers of one place at once: the server's where they are in, else those of last time. `place` null: there is
 * none to ask about.
 */
export function usePresences<K extends string>(
  answers: Record<K, boolean | undefined>,
  place: string | null,
): Record<K, Known> {
  const session = useSession().data
  const who = session?.mode === 'accounts' ? session.user?.id : undefined
  const told = JSON.stringify(answers)
  useEffect(() => {
    if (who && place !== null) remember(who, place, JSON.parse(told) as Record<string, boolean>)
  }, [who, place, told])
  const last = who && place !== null ? recall(who, place) : NONE
  const out = {} as Record<K, Known>
  for (const k of Object.keys(answers) as K[]) out[k] = known(answers[k] ?? last[k])
  return out
}

/**
 * One answer. `error` is why there is none: an answer that was lost on the way says nothing, so it is as it was; one that
 * was refused leaves it to the server, which is asked again by what is shown.
 */
export function usePresence(
  question: string,
  answer: boolean | undefined,
  place: string | null,
  error?: unknown,
): Known {
  const last = usePresences({ [question]: answer }, place)[question]
  return answer === undefined && error && !isLost(error) ? 'on' : last
}

/**
 * The rows of a list that come and go by such answers. While a mouse is over the list, or a finger on it, no row at the
 * pointer or before it comes or goes: what is pressed is what was pointed at. `rows` are the names of its rows, which each
 * has as `data-listed`.
 */
export function useStillUnderPointer<T extends string>(list: RefObject<HTMLElement | null>, rows: readonly T[]): T[] {
  const [at, setAt] = useState<string | null>(null)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const over = (e: PointerEvent) => {
      const row = (e.target as Element | null)?.closest?.('[data-listed]')?.getAttribute('data-listed')
      if (row) setAt(row)
    }
    const away = () => setAt(null)
    const lifted = (e: PointerEvent) => void (e.pointerType !== 'mouse' && away())
    el.addEventListener('pointerover', over)
    el.addEventListener('pointerleave', away)
    el.addEventListener('pointercancel', away)
    el.addEventListener('pointerup', lifted)
    return () => {
      el.removeEventListener('pointerover', over)
      el.removeEventListener('pointerleave', away)
      el.removeEventListener('pointercancel', away)
      el.removeEventListener('pointerup', lifted)
    }
  })
  const [kept, setKept] = useState<readonly T[]>(rows)
  const upTo = (all: readonly T[]) => all.slice(0, all.indexOf(at as T) + 1).join('\n')
  const holds = at !== null && kept.includes(at as T) && upTo(kept) !== upTo(rows)
  if (!holds && kept.join('\n') !== rows.join('\n')) setKept(rows)
  return [...(holds ? kept : rows)]
}

/** The items of a menu: none comes while it is open. (One that went is not there to be pressed.) */
export function useItemsWhileClosed<T extends { key: string }>(open: boolean, items: T[]): T[] {
  const keys = useWhileClosed(open, items.map((x) => x.key).join('\n')).split('\n')
  return items.filter((x) => keys.includes(x.key))
}

/** What a menu offers: it does not change while the menu is open. `value` is compared by its words. */
export function useWhileClosed<T extends string | boolean | null>(open: boolean, value: T): T {
  const [kept, setKept] = useState(value)
  if (!open && kept !== value) setKept(value)
  return open ? kept : value
}
