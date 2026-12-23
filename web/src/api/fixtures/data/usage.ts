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
  // Who was on which version of an app: apart from `rows`, because each person is once on each platform.
  versions: UsageStateRow[]
  // Days ago that were not counted.
  missed: number[]
}

export interface UsageStateRow {
  client: string
  // The app's version, "unknown" where it did not send one.
  version: string
  // 60 days, the oldest first and the last one today.
  people: number[]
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
  seedSpread(store)
}

// A version's people from its points, [days ago, people] with the oldest first; straight between two of them.
export function stateRow(client: string, version: string, ...points: [number, number][]): UsageStateRow {
  const at = (ago: number) => {
    if (ago > points[0][0]) return 0
    const next = points.findIndex(([d]) => d <= ago)
    if (next < 0) return points[points.length - 1][1]
    const [d, n] = points[next]
    const [before, m] = points[next - 1] ?? [d, n]
    return before === d ? n : Math.round(n + ((m - n) * (ago - d)) / (before - d))
  }
  return { client, version, people: Array.from({ length: USAGE_DAYS }, (_, i) => at(USAGE_DAYS - 1 - i)) }
}

// Two upgrades of the Windows app spreading, and a few versions on the other platforms.
function seedSpread(store: UsageStore) {
  const row = (client: string, version: string, ...points: [number, number][]) =>
    store.versions.push(stateRow(client, version, ...points))
  const windows = 'desktop.windows'
  row(windows, '1.0.0', [59, 4], [40, 3], [20, 2], [0, 1])
  row(windows, '1.0.3', [59, 9], [40, 7], [25, 4], [15, 2], [0, 1])
  row(windows, '1.1.0', [59, 19], [30, 22], [21, 20], [16, 13], [10, 7], [5, 5], [0, 3])
  row(windows, '1.2.0-beta.2', [34, 1], [28, 3], [22, 5], [17, 2], [10, 1], [0, 1])
  row(windows, '1.2.0', [20, 3], [16, 11], [10, 20], [7, 23], [5, 20], [2, 16], [0, 15])
  row(windows, '1.2.1', [6, 3], [4, 8], [2, 11], [0, 12])
  row('desktop.macos', '1.0.3', [59, 3], [20, 1], [0, 1])
  row('desktop.macos', '1.1.0', [59, 14], [12, 12], [6, 6], [0, 3])
  row('desktop.macos', '1.2.0', [13, 3], [6, 9], [0, 15])
  row('desktop.linux', '1.2.0', [6, 1], [0, 3])
  row('ios', '1.2.0', [59, 17], [25, 12], [12, 4], [0, 2])
  row('ios', '1.3.0', [30, 2], [20, 10], [0, 16])
  row('android', '1.2.0', [59, 8], [20, 5], [0, 2])
  row('android', '1.3.0', [25, 1], [15, 6], [0, 8])
  row('android', 'unknown', [59, 1], [0, 1])
  store.missed = [17, 16, 9]
}

// Many versions of one app, a few people on each; every tenth name is a pre-release of 32 characters.
export function seedUsageVersions(store: UsageStore, count = 100, client = 'desktop.windows') {
  store.since ??= USAGE_DAYS - 1
  for (let i = 0; i < count; i++) {
    const version = i % 10 === 9 ? `0.9.${i}-nightly.20261201.`.padEnd(32, '7') : `0.9.${i}`
    store.versions.push(stateRow(client, version, [USAGE_DAYS - 1, 1 + (i % 3)]))
  }
}
