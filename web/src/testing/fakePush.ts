// A browser that can be pushed to, as far as the page sees one: the permission, the service worker's registration and
// its one subscription, and what the worker says to the page.

import { vi } from 'vitest'

export interface FakeSubscription {
  endpoint: string
  options: { applicationServerKey: ArrayBuffer }
  unsubscribed: boolean
  unsubscribe: () => Promise<boolean>
  toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } }
}

export function fakePushBrowser(
  permission: NotificationPermission = 'default',
  asked: NotificationPermission = 'granted',
) {
  const made: FakeSubscription[] = []
  const registered: string[] = []
  let current: FakeSubscription | null = null
  const listeners = new Set<(e: MessageEvent) => void>()
  const subscribe = async (o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
    const sub: FakeSubscription = {
      endpoint: `https://fcm.googleapis.com/fcm/send/${made.length + 1}`,
      options: { applicationServerKey: o.applicationServerKey.slice().buffer },
      unsubscribed: false,
      unsubscribe: async () => {
        sub.unsubscribed = true
        if (current === sub) current = null
        return true
      },
      toJSON: () => ({ endpoint: sub.endpoint, keys: { p256dh: `B${'a'.repeat(86)}`, auth: 'a'.repeat(22) } }),
    }
    made.push(sub)
    return (current = sub)
  }
  // What the worker has on the screen.
  const shown: { close: () => void }[] = []
  const registration = {
    pushManager: { getSubscription: async () => current, subscribe },
    getNotifications: async () => [...shown],
  }
  // Web Locks, which jsdom lacks: one holder of a name at a time.
  const held = new Map<string, Promise<unknown>>()
  const locks = {
    request: (name: string, work: () => Promise<unknown>) => {
      const done = (held.get(name) ?? Promise.resolve()).then(work)
      held.set(
        name,
        done.catch(() => undefined),
      )
      return done
    },
  }
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  const serviceWorker = {
    register: async (url: string) => (registered.push(url), registration),
    ready: Promise.resolve(registration),
    getRegistration: async () => registration,
    addEventListener: (_: string, fn: (e: MessageEvent) => void) => void listeners.add(fn),
    removeEventListener: (_: string, fn: (e: MessageEvent) => void) => void listeners.delete(fn),
    startMessages: () => undefined,
  }
  class FakeNotification {
    static permission = permission
    static requestPermission = vi.fn(async () => (FakeNotification.permission = asked))
  }
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', FakeNotification)
  return {
    made,
    registered,
    shown,
    Notification: FakeNotification,
    subscription: () => current,
    // What the worker posts, with whether the page answered on the port.
    say: (data: unknown) => {
      let answered = false
      const port = { postMessage: () => (answered = true) }
      listeners.forEach((fn) => fn({ data, ports: [port] } as unknown as MessageEvent))
      return answered
    },
    remove: () => {
      delete (navigator as { serviceWorker?: unknown }).serviceWorker
      delete (navigator as { locks?: unknown }).locks
      vi.unstubAllGlobals()
    },
  }
}
