// A stand-in for a desktop shell that keeps downloads (apps.md §7.7), for the mock dev server only: it puts
// `window.petalbookShell` in the page before the app's scripts. MOCK_DOWNLOADS says what there is at the start:
// none, idle, active, unknown (active, with no known size), paused,
// attention, done, or cycle (they take turns). In the
// browser's console `petalbookDownloads('paused', 0.4)` changes it; a press on the icon is written there.

const START: Record<string, [string, number | null]> = {
  none: ['none', null],
  idle: ['idle', null],
  active: ['active', 0.45],
  unknown: ['active', null],
  paused: ['paused', 0.45],
  attention: ['attention', 0.7],
  done: ['done', 1],
  cycle: ['active', 0],
}

export function downloadsShell(scene: string): string {
  const [state, progress] = START[scene] ?? START.active!
  return `
(() => {
  let now = ${JSON.stringify({ state, progress })}
  const handlers = new Set()
  const set = (state, progress = null) => {
    now = { state, progress }
    handlers.forEach((h) => h(now))
  }
  window.petalbookDownloads = set
  window.petalbookShell = {
    bridge: 1,
    platform: 'desktop',
    os: 'linux',
    place: 'account',
    calls: ['downloads.state', 'downloads.show'],
    events: ['downloads.changed'],
    call: (name, payload) => {
      if (name === 'downloads.state') return Promise.resolve(now)
      console.log(name, JSON.stringify(payload))
      return Promise.resolve()
    },
    on: (name, handler) => {
      if (name === 'downloads.changed') handlers.add(handler)
      return () => handlers.delete(handler)
    },
  }
  if (${scene === 'cycle'}) {
    const turns = [
      ...[0, 0.2, 0.4, 0.6, 0.8].map((p) => ['active', p]),
      ['active', null], ['active', null], ['paused', 0.8], ['paused', 0.8], ['attention', 0.8], ['attention', 0.8],
      ['done', 1], ['done', 1], ['idle', null], ['idle', null], ['none', null], ['none', null],
    ]
    let i = 0
    setInterval(() => set(...turns[++i % turns.length]), 900)
  }
})()
`
}
