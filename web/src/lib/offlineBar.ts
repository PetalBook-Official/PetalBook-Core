// When the bar at the top of the window says that there is no connection (components/OfflineBar), on the pages that have
// it. It follows the label (lib/connectionLabel), whose word for that it takes over; the label says the rest.
//
//   - it goes 2 seconds after the label did, and says meanwhile that the connection is back
//   - a connection that comes and goes is told by the label ("unstable"). Away again meanwhile, the bar waits 10 seconds:
//     it moves the page, and must not come and go with every hiccup

import { useLayoutEffect, useSyncExternalStore } from 'react'
import type { Label } from './connectionLabel'
import { connectionLabel } from './connectionWatch'

// wobble: away, and the label says still that the connection is unstable.
export type Told = 'away' | 'back' | 'wobble' | null

export const barPace = { back: 2_000, wobble: 10_000, between: 400 }

export function createOfflineBar(label: { get(): Label; subscribe(fn: () => void): () => void }) {
  const listeners = new Set<() => void>()
  let told: Told = label.get() === 'away' ? 'away' : null
  let last = label.get()
  let timer: ReturnType<typeof setTimeout> | undefined
  const say = (next: Told) => {
    if (next === told) return
    told = next
    listeners.forEach((fn) => fn())
  }
  const later = (ms: number, next: Told) => {
    timer = setTimeout(() => say(next), ms)
  }
  label.subscribe(() => {
    const before = last
    last = label.get()
    if (last === before) return
    if (last === 'away') {
      clearTimeout(timer)
      if (before !== 'unstable') return say('away')
      say('wobble')
      later(barPace.wobble, 'away')
    } else if (before === 'away') {
      clearTimeout(timer)
      if (told !== 'away' || last === 'unstable') return say(null)
      say('back')
      later(barPace.back, null)
    }
  })
  return {
    get: () => told,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
}
export const offlineBar = createOfflineBar(connectionLabel)

// --- the pages that have it: the frames that a person works in. The sign-in pages and the print view have the label. ---

let places = 0
let here = false
let leaving: ReturnType<typeof setTimeout> | undefined
const placeListeners = new Set<() => void>()
function look(next: boolean) {
  if (next === here) return
  here = next
  placeListeners.forEach((fn) => fn())
}
function addPlace() {
  places++
  clearTimeout(leaving)
  look(true)
  return () => {
    // The next page's frame may be on its way.
    if (--places === 0) leaving = setTimeout(() => look(false), barPace.between)
  }
}
export function useOfflineBarPlace() {
  useLayoutEffect(addPlace, [])
}
export const offlineBarHere = {
  get: () => here,
  subscribe: (fn: () => void) => {
    placeListeners.add(fn)
    return () => void placeListeners.delete(fn)
  },
}
export const useOfflineBar = (): { told: Told; here: boolean } => ({
  told: useSyncExternalStore(offlineBar.subscribe, offlineBar.get),
  here: useSyncExternalStore(offlineBarHere.subscribe, offlineBarHere.get),
})
