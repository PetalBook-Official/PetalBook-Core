// What this browser has to do with Web Push without asking the server anything: whether it can, whose subscription it
// holds, and ending it. (Subscribing is lib/webPush, which needs the API client; the client needs this to end it.)

import { lastingStorage } from './lastingStorage'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

export const WORKER_URL = '/push-worker.js'
// Whether this browser is to be pushed to, by the person's id: kept through a sign-out (lib/leftBehind).
export const WISH = 'pb.push.to.'
// Whose the browser's subscription is.
const OWNER = 'pb.push.owner'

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
export const setOwnerOfPush = (who: string | null) => store(OWNER, who)

// Counts the endings, so that a subscribing that was under way does not outlive one.
let ended = 0
export const pushEndings = () => ended

export async function unsubscribeBrowser(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  await subscription?.unsubscribe()
}

const MOST_MS = 2000
// Ends the subscription at a sign-out, and when the session is found to be over: what is on its way must not open for
// whoever signs in next. It does not wait long, and never fails.
export async function endBrowserPush(): Promise<void> {
  if (viewAsId() !== null || ownerOfPush() === null || canPush() !== 'yes') return
  ended++
  setOwnerOfPush(null)
  await Promise.race([unsubscribeBrowser(), new Promise((r) => setTimeout(r, MOST_MS))]).catch(() => undefined)
}
