// Notices of an open page (the Notifications API): on wherever the browser allows them, until the person switches them
// off. The switching off is the person's, one of their preferences (prefsStore: their personal space when they have
// one), so it says nothing about the next person who signs in on this browser; the permission is the browser's.
// A browser that can be pushed to, on a server that offers it, has Web Push instead (lib/webPush) and shows none of
// these. Whether a notice names who and what is the account's `details` (components/notifications/usePushPrefs); without
// an account it is DETAILS_KEY, off unless the person asks.

import { lastingStorage } from './lastingStorage'
import { prefsStore } from './prefsStore'
import { canPush, ownerOfPush } from './pushSubscription'
import { noticesByShell, type NoticesState } from './shell'

const KEY = 'pb.notify.browser'
const DETAILS_KEY = 'pb.notify.details'

export type BrowserNotifyState = 'unsupported' | 'insecure' | 'denied' | 'on' | 'off'

const api = (): typeof Notification | null =>
  typeof window !== 'undefined' && 'Notification' in window ? window.Notification : null

export const browserNotifySwitchedOff = (): boolean => prefsStore().read(KEY) === false

export function setBrowserNotify(on: boolean): void {
  if (on) prefsStore().remove(KEY)
  else prefsStore().write(KEY, false)
}

// Whether a notice names the space and the person (off unless the person asks).
export const browserNoticeDetails = (): boolean => prefsStore().read(DETAILS_KEY) === true
export function setBrowserNoticeDetails(on: boolean): void {
  if (on) prefsStore().write(DETAILS_KEY, true)
  else prefsStore().remove(DETAILS_KEY)
}

// What the setting is now: it can only be on while the browser allows notifications.
export function browserNotifyState(): BrowserNotifyState {
  const n = api()
  if (!n) return 'unsupported'
  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) return 'insecure'
  if (n.permission === 'denied') return 'denied'
  return !browserNotifySwitchedOff() && n.permission === 'granted' ? 'on' : 'off'
}

// Asks the browser (this is what shows its prompt: call it from the person's click, after saying why) and switches the
// notices on again when it is allowed.
export async function enableBrowserNotify(): Promise<BrowserNotifyState> {
  const n = api()
  if (!n) return 'unsupported'
  if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) return 'insecure'
  let permission = n.permission
  if (permission === 'default') {
    try {
      permission = await n.requestPermission()
    } catch {
      permission = 'default'
    }
  }
  if (permission === 'granted') setBrowserNotify(true)
  return browserNotifyState()
}

export function disableBrowserNotify(): BrowserNotifyState {
  setBrowserNotify(false)
  return browserNotifyState()
}

// Whether the bell should go on asking while the tab is in the background (a notice is for when nobody is looking). A
// browser that is pushed to need not: the service worker says when something came.
export const browserNotifyOn = (): boolean =>
  noticesByShell() ? appNotifyOn() : browserNotifyState() === 'on' && !(canPush() === 'yes' && ownerOfPush() !== null)

// In an app whose shell shows notices they are on until the person turns them off: what the system allows is set there.
const APP_KEY = 'pb.notify.app'
export const appNotifyOn = (): boolean => noticesByShell() && prefsStore().read(APP_KEY) !== false
export function setAppNotify(on: boolean): void {
  if (on) prefsStore().remove(APP_KEY)
  else prefsStore().write(APP_KEY, false)
}

// What the shell said last of the system's notices (lib/shell, `noticesState`), so that the settings say it at once the
// next time. Of this device, whoever is signed in.
const SYSTEM_KEY = 'pb.notify.system'
export function lastNoticesState(): NoticesState | null {
  try {
    return (lastingStorage()?.getItem(SYSTEM_KEY) as NoticesState | null) ?? null
  } catch {
    return null
  }
}
export function rememberNoticesState(state: NoticesState): void {
  try {
    lastingStorage()?.setItem(SYSTEM_KEY, state)
  } catch {
    // No room: it is asked again the next time.
  }
}

// `tag`: the notification's id where one is named, which the service worker's notice of it has as well (public/push-worker.js).
export function showBrowserNotice(
  title: string,
  body: string,
  onClick: () => void,
  tag = 'petalbook-notifications',
): void {
  const N = api()
  if (!N || browserNotifyState() !== 'on') return
  try {
    // One notice at a time: a new one takes the place of the one before.
    const n = new N(title, { body, tag })
    n.onclick = () => {
      try {
        window.focus()
        n.close()
      } catch {
        // Nothing to focus.
      }
      onClick()
    }
  } catch {
    // Some browsers only allow it from a service worker: nothing is shown.
  }
}
