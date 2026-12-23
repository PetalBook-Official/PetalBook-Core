// The usage overview's counts (docs/api.md, "Usage overview"): made-up days for a demo or a test. A fixture that seeds
// none has counted nothing yet.

export interface UsageRow {
  // "desktop.windows", "web.chrome", "ios".
  client: string
  // "" for a browser, the app's version otherwise.
  version: string
  // 60 days, the oldest first and the last one today.
  people: number[]
  // Days ago that it was first counted.
  first: number
}

export interface UsageStore {
  // Days ago of the first count; null while there is none.
  since: number | null
  rows: UsageRow[]
}

export const USAGE_DAYS = 60

// A number from 0.8 to 1.2, the same every time for the same row and day.
function wobble(seed: string, ago: number): number {
  let h = 2166136261
  for (const c of `${seed}:${ago}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return 0.8 + ((h >>> 0) % 401) / 1000
}

// One row: `base` people on a working day, `weekend` of that on a Saturday or a Sunday, `shape` by days ago.
export function usageRow(
  client: string,
  version: string,
  base: number,
  options: { first?: number; weekend?: number; shape?: (ago: number) => number; now?: number } = {},
): UsageRow {
  const { first = USAGE_DAYS - 1, weekend = 0.5, shape = () => 1, now = Date.now() } = options
  return {
    client,
    version,
    first,
    people: Array.from({ length: USAGE_DAYS }, (_, i) => {
      const ago = USAGE_DAYS - 1 - i
      if (ago > first) return 0
      const day = new Date(now - ago * 86_400_000).getUTCDay()
      const k = (day === 0 || day === 6 ? weekend : 1) * wobble(`${client}/${version}`, ago)
      return Math.round(base * k * shape(ago))
    }),
  }
}

export function seedUsage(store: UsageStore, now = Date.now()) {
  const row = (c: string, v: string, base: number, o: Parameters<typeof usageRow>[3] = {}) =>
    store.rows.push(usageRow(c, v, base, { now, ...o }))
  store.since = USAGE_DAYS - 1
  row('web.chrome', '', 46)
  row('web.safari', '', 21, { weekend: 0.8 })
  row('web.firefox', '', 9)
  row('web.edge', '', 7, { weekend: 0.2 })
  row('web.other', '', 1)
  row('desktop.windows', '1.2.0', 24, { first: 12, shape: (a) => (a > 6 ? 0.5 : 1) })
  row('desktop.windows', '1.1.0', 11, { shape: (a) => (a > 12 ? 1.8 : 0.6) })
  // Gone for a week: a version that is leaving.
  row('desktop.windows', '1.0.3', 6, { shape: (a) => (a < 8 ? 0 : 1) })
  row('desktop.macos', '1.2.0', 13, { first: 12 })
  row('desktop.macos', '1.1.0', 4)
  row('desktop.linux', '1.2.0', 3, { first: 5 })
  row('ios', '1.3.0', 18, { weekend: 0.9 })
  row('android', '1.3.0', 8, { weekend: 1.1 })
  row('android', 'unknown', 1)
  // A client that did not say what it is.
  row('unknown', '', 2)
}
