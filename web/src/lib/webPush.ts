// This browser's subscription to Web Push (docs/api.md, "Push"): made wherever the browser allows notifications,
// unless the person turned them off here; sent at each start and after each sign-in, and made anew when the server's
// key changed or it was another person's. Also the one question the browser is asked about them unbidden.

import { pushApi } from '@/api/push'
import { browserNotifySwitchedOff } from './browserNotify'
import {
  ASKED,
  browserSubscription,
  canPush,
  locked,
  OFF,
  ownerOfPush,
  pushEndings,
  setOwnerOfPush,
  store,
  stored,
  unsubscribeBrowser,
  WORKER_URL,
} from './pushSubscription'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

export type BrowserPushState = 'on' | 'off' | 'denied'

const turnedOff = (who: string) => stored(OFF + who) !== null

export function browserPushState(who: string): BrowserPushState {
  if (Notification.permission === 'denied') return 'denied'
  return !turnedOff(who) && ownerOfPush() === who && Notification.permission === 'granted' ? 'on' : 'off'
}

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
function sameKey(key: ArrayBuffer | null | undefined, now: Uint8Array): boolean {
  if (!key) return false
  const was = new Uint8Array(key)
  return was.length === now.length && was.every((b, i) => b === now[i])
}

// Told after each change, so that what shows the state reads it again.
const listeners = new Set<() => void>()
let underWay = 0
export const browserPushWorking = () => underWay > 0
export function onBrowserPush(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

// One at a time, in this tab and among the tabs: two would subscribe and unsubscribe under each other.
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = () => locked(work)
  underWay++
  const done = queue.then(turn, turn)
  queue = done
    .catch(() => undefined)
    .then(() => {
      underWay--
      listeners.forEach((listener) => listener())
    })
  return done
}

async function bring(who: string): Promise<void> {
  if (turnedOff(who) || Notification.permission !== 'granted') {
    // What the browser really holds decides, whatever was noted of it.
    if ((await browserSubscription()) === null && ownerOfPush() === null) return
    await unsubscribeBrowser()
    setOwnerOfPush(null)
    await pushApi.removeBrowser()
    return
  }
  const ending = pushEndings()
  const key = bytes((await pushApi.browserKey()).key)
  await navigator.serviceWorker.register(WORKER_URL)
  const { pushManager } = await navigator.serviceWorker.ready
  let subscription = await pushManager.getSubscription()
  if (subscription && (ownerOfPush() !== who || !sameKey(subscription.options.applicationServerKey, key))) {
    await subscription.unsubscribe()
    setOwnerOfPush(null)
    subscription = null
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  // Signed out meanwhile: nothing of this stays.
  if (ending !== pushEndings()) return void (await subscription.unsubscribe())
  setOwnerOfPush(who)
  const { endpoint, keys } = subscription.toJSON()
  await pushApi.addBrowser({ endpoint: endpoint!, keys: { p256dh: keys!.p256dh!, auth: keys!.auth! } })
}

// At each start and after a sign-in. What cannot be done now is done at the next.
export async function syncBrowserPush(who: string): Promise<void> {
  if (canPush() !== 'yes' || viewAsId() !== null) return
  await inTurn(() => bring(who)).catch(() => undefined)
}

// The system's question is put to a person once: by their press here or in the settings.
export const askedAboutNotices = (who: string) => store(ASKED + who, '1')

// At the person's first press on the bell, where the browser was never asked: only upon a press may it be. `pushed`:
// this browser can be pushed to and the server offers it; else the notices of an open page are what is asked for.
export function askAtFirstPress(who: string, pushed: boolean): void {
  if (inShell() || canPush() === 'homeScreen' || viewAsId() !== null) return
  if (typeof Notification === 'undefined' || window.isSecureContext === false) return
  if (Notification.permission !== 'default' || stored(ASKED + who) !== null) return
  // Switched off: nothing to ask for. ('off' with the question open says that they were not.)
  if (pushed ? turnedOff(who) : browserNotifySwitchedOff()) return
  askedAboutNotices(who)
  void Notification.requestPermission()
    .then((permission) => (pushed && permission === 'granted' ? syncBrowserPush(who) : undefined))
    .catch(() => undefined)
}

// From the person's press: the system's question is the first thing asked, while the press still counts.
export async function enableBrowserPush(who: string): Promise<BrowserPushState> {
  let permission = Notification.permission
  if (permission === 'default') {
    askedAboutNotices(who)
    permission = await Notification.requestPermission()
  }
  if (permission !== 'granted') return browserPushState(who)
  const was = stored(OFF + who)
  store(OFF + who, null)
  try {
    await inTurn(() => bring(who))
  } catch (e) {
    await inTurn(end).catch(() => undefined)
    store(OFF + who, was)
    throw e
  }
  return browserPushState(who)
}

async function end(): Promise<void> {
  try {
    await unsubscribeBrowser()
    setOwnerOfPush(null)
  } finally {
    // The server stops sending also where the browser could not end it.
    await pushApi.removeBrowser()
  }
}

export async function disableBrowserPush(who: string): Promise<void> {
  store(OFF + who, '1')
  await inTurn(end)
}
