// What this browser has to do with Web Push without asking the server anything: whether it can, whose subscription it
// holds, and ending it. (Subscribing is lib/webPush, which needs the API client; the client needs this to end it.)

import { lastingStorage } from './lastingStorage'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

export const WORKER_URL = '/push-worker.js'
// Notifications are on wherever the system allows them. What is kept, by the person's id and through a sign-out
// (lib/leftBehind): that they turned them off for this browser, and that the system's question was put to them.
export const OFF = 'pb.push.off.'
export const ASKED = 'pb.push.asked.'
// Whose the browser's subscription is. It is the device's: kept until the subscription is gone.
const OWNER = 'pb.push.owner'
// The same for the service worker, which has no local storage (public/push-worker.js reads it by these names), and the
// name of the lock under which the tabs and the worker take turns.
const SHARED = 'pb.push'

// `homeScreen`: a site on an iPhone or iPad gets these once it is on the Home Screen. `no`: an app, or a browser
// without them.
export type PushHere = 'yes' | 'homeScreen' | 'no'
export function canPush(): PushHere {
  if (typeof window === 'undefined' || inShell()) return 'no'
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)
    return window.isSecureContext === false ? 'no' : 'yes'
  // Only the browser of an iPhone or iPad says whether the site stands on the Home Screen.
  return (navigator as Navigator & { standalone?: boolean }).standalone === false ? 'homeScreen' : 'no'
}

export function stored(key: string): string | null {
  try {
    return lastingStorage()?.getItem(key) ?? null
  } catch {
    return null
  }
}
export function store(key: string, value: string | null): void {
  try {
    if (value === null) lastingStorage()?.removeItem(key)
    else lastingStorage()?.setItem(key, value)
  } catch {
    // No room: it is asked for again at the next start.
  }
}
export const ownerOfPush = () => stored(OWNER)
export function setOwnerOfPush(who: string | null): void {
  store(OWNER, who)
  tellWorker(who)
}

function tellWorker(who: string | null): void {
  try {
    const opening = indexedDB.open(SHARED, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('kept')
    opening.onsuccess = () => {
      const db = opening.result
      const kept = db.transaction('kept', 'readwrite').objectStore('kept')
      if (who === null) kept.delete('owner')
      else kept.put(who, 'owner')
      db.close()
    }
  } catch {
    // No database here: the worker then subscribes nothing again, and the next start does.
  }
}

// One tab (or the worker) at a time, where the browser can say so.
export function locked<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? (navigator.locks.request(SHARED, work) as Promise<T>) : work()
}

// Counts the endings, so that a subscribing that was under way does not outlive one.
let ended = 0
export const pushEndings = () => ended

export async function browserSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager.getSubscription()) ?? null
}

export async function unsubscribeBrowser(): Promise<void> {
  await (await browserSubscription())?.unsubscribe()
}

// What the worker showed is the one's whose subscription it was.
async function closeShown(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration()
  for (const shown of (await registration?.getNotifications?.()) ?? []) shown.close()
}

const MOST_MS = 2000
// How long another tab's turn is waited for before the ending goes ahead without one.
const TURN_MS = 1000
const after = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Ends the subscription at a sign-out, and when the session is found to be over or another person's: what is on its
// way must not open for whoever comes next. It does not wait long, and never fails. The owner is forgotten only once
// the subscription is gone, so that what failed is made up for later.
export async function endBrowserPush(): Promise<void> {
  if (viewAsId() !== null) return
  ended++
  if (ownerOfPush() === null || canPush() !== 'yes') return
  let begun: Promise<void> | null = null
  const end = () =>
    (begun ??= Promise.all([closeShown(), unsubscribeBrowser().then(() => setOwnerOfPush(null))]).then(() => undefined))
  const turn = locked(end)
  turn.catch(() => undefined)
  await Promise.race([turn, after(TURN_MS).then(end), after(MOST_MS)]).catch(() => undefined)
}

// The session names somebody (or nobody): a subscription of anyone else ends.
export async function pushBelongsTo(who: string | null): Promise<void> {
  const owner = ownerOfPush()
  if (owner !== null && owner !== who) await endBrowserPush()
}
