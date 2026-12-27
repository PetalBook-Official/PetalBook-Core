// A stand-in for the shell of a phone's app in its account place (apps.md §7.1), for the mock dev server only: it puts
// `window.petalbookShell` in the page before the app's scripts. Its own pages have been used; opening them is only said in
// the console.
export function phoneShell(): string {
  return `
(() => {
  const places = [
    { id: 'local', kind: 'local', name: '', used: true },
    { id: 'account', kind: 'account', name: 'Danika', used: true },
  ]
  window.petalbookShell = {
    bridge: 1,
    platform: 'ios',
    os: 'ios',
    place: 'account',
    calls: ['places.list', 'places.open'],
    events: [],
    call: (name, payload) => {
      if (name === 'places.list') return Promise.resolve(places)
      console.log(name, JSON.stringify(payload))
      return Promise.resolve()
    },
    on: () => () => {},
  }
})()
`
}
