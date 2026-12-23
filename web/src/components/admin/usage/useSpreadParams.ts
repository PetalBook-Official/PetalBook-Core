import { useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { rangeOf, type Count, type Spread, type VersionRange } from './spread'

export const RANGES = ['today', 'days7', 'days30', 'custom'] as const
export type RangeChoice = (typeof RANGES)[number]

const PLATFORM = /^(desktop\.(windows|macos|linux|other)|ios|android)$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
// A day that exists: 30 February is read as a day of March, and so does not come back as written.
export const isDay = (s: string) =>
  DAY.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
const NAMES = ['platform', 'range', 'from', 'to', 'since', 'before', 'count'] as const

// The filters of the version distribution are in the address, so that it can be shared. Changing one replaces the entry
// and keeps its state, which is what closing a drawer by Back goes by. `prefix` keeps the names of two of them apart.
// While `still` (a drawer on its way out, whose filters have left the address) they stay what they were.
export function useSpreadParams(prefix: string, still = false) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const [held, setHeld] = useState(() => params.toString())
  if (!still && held !== params.toString()) setHeld(params.toString())
  const source = still ? new URLSearchParams(held) : params
  const get = (name: string) => source.get(prefix + name) ?? ''
  const set = (next: Record<string, string>) =>
    setParams(
      (prev) => {
        const to = new URLSearchParams(prev)
        for (const [name, value] of Object.entries(next)) {
          if (value) to.set(prefix + name, value)
          else to.delete(prefix + name)
        }
        return to
      },
      { replace: true, state: location.state },
    )

  // What an address says and does not exist is as if it said nothing.
  const platform = PLATFORM.test(get('platform')) ? get('platform') : ''
  let range = (RANGES.find((r) => r === get('range')) ?? 'days30') as RangeChoice
  let from = get('from')
  let to = get('to')
  const now = new Date().toISOString().slice(0, 10)
  if (range !== 'custom' || !isDay(from) || !isDay(to) || from > to || to > now) {
    from = ''
    to = ''
    if (range === 'custom') range = 'days30'
  }
  const versions: VersionRange = { since: get('since'), before: get('before') }
  const count: Count = get('count') === 'devices' ? 'devices' : 'people'

  // What the address has to say instead, once `data` answers it: empty while it says nothing that does not exist.
  // `fixed` is a platform the address does not choose.
  const corrections = (data: Spread, fixed: boolean): Partial<Record<(typeof NAMES)[number], string>> => {
    const applied = rangeOf(data, versions)
    const known = !fixed && data.clients.some((c) => c.client === platform)
    const right: Record<(typeof NAMES)[number], string> = {
      platform: known ? platform : '',
      range: RANGES.some((r) => r === get('range')) && (get('range') !== 'custom' || from) ? get('range') : '',
      // Days before the first that is kept are moved up to it.
      from: from && data.from,
      to: to && data.to,
      since: applied.since,
      before: applied.before,
      count: get('count') === 'devices' || get('count') === 'people' ? get('count') : '',
    }
    return Object.fromEntries(NAMES.filter((n) => get(n) !== right[n]).map((n) => [n, right[n]]))
  }

  return { platform, range, from, to, versions, count, set, corrections }
}
