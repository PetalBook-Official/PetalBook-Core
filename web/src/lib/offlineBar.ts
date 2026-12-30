// When the bar at the top of the window says that there is no connection (components/OfflineBar), on the pages that have
// it. It follows the label (lib/connectionLabel), whose word for that it takes over; the label says the rest.
//
//   - it goes 2 seconds after the label did, and says meanwhile that the connection is back
//   - a connection that comes and goes is told by the label ("unstable"). Away again meanwhile, the bar waits 10 seconds:
//     it moves the page, and must not come and go with every hiccup
//
// The same bar says that the app's own engine for the spaces kept here stays stopped, and that the app is too old for the
// server (lib/appTooOld). When it has none of these to say, it says of the page that is open that a newer version made it
// (lib/newerPage).

import { useLayoutEffect, useSyncExternalStore } from 'react'
import { engineStopped } from '@/api/engine'
import { connection } from '@/api/exchange'
import { useAppTooOld } from './appTooOld'
import type { Label } from './connectionLabel'
import { connectionLabel } from './connectionWatch'
import { onSides, spacesHere } from './deviceSides'
import { useNewerPageSaid, useNewerTextSaid } from './newerPage'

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

// The app's own engine stays stopped (api/engine): that is said in the same row, before the connection. It is a matter
// where pages are asked of it: with a space on the device, or without a connection.
const engineBar = createOfflineBar({
  get: () => (engineStopped.get() && (spacesHere().length > 0 || connection.state() === 'away') ? 'away' : null),
  subscribe: (fn) => {
    const off = [engineStopped.subscribe(fn), onSides(fn), connection.subscribe(fn)]
    return () => off.forEach((end) => end())
  },
})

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
// engine: it is that one that is spoken of. old: what has to be updated, once there is a connection. newer: that a newer
// version made the page, when there is nothing else; `text`: what was typed there and not saved, which comes before `old`. With both, `wobble` is still the label's to say.
export function useOfflineBar() {
  const server = useSyncExternalStore(offlineBar.subscribe, offlineBar.get)
  const own = useSyncExternalStore(engineBar.subscribe, engineBar.get)
  const stopped = useSyncExternalStore(engineStopped.subscribe, engineStopped.get)
  const here = useSyncExternalStore(offlineBarHere.subscribe, offlineBarHere.get)
  // (No matter any more, and yet not there again: nothing is said of that.)
  const engine = own === 'away' || (own === 'back' && !stopped)
  const wobble = !engine && server === 'wobble'
  const tooOld = useAppTooOld()
  const free = !engine && (server === null || wobble)
  const made = useNewerPageSaid() && free
  const typed = useNewerTextSaid()
  const text = made ? typed : null
  const old = free && !text && tooOld
  const newer = made && !old
  const told: Told = engine ? own : old || newer ? 'away' : server
  return { told, here, engine, old, newer, text, wobble }
}
