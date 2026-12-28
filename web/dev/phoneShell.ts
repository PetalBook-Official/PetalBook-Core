// A stand-in for the shell of a phone's app in its account place (apps.md §7.1), for the mock dev server only: it puts
// `window.petalbookShell` in the page before the app's scripts. Its own pages have been used; opening them is only said in
// the console.
// MOCK_STORAGE: it keeps spaces (the dev server answers for its engine); `local`: the page is of the device's own place.
export function phoneShell(keeps = false, place: 'local' | 'account' = 'account', computer = false): string {
  return `
(() => {
  const places = [
    { id: 'local', kind: 'local', name: '', used: true },
    { id: 'account', kind: 'account', name: 'Danika', used: true },
  ]
  window.petalbookShell = {
    bridge: 1,
    platform: '${computer ? 'desktop' : 'ios'}',
    os: '${computer ? 'macos' : 'ios'}',
    place: '${place}',
    calls: ['places.list', 'places.open'${keeps ? ", 'copies.set'" : ''}],
    events: [${keeps ? "'copies.changed'" : ''}],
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
