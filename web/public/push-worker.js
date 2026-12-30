// Web Push, and nothing else (docs/api.md, "Push"): no fetch handler and no cache, so it can never serve an old
// interface. Every push shows a notice, as browsers punish a silent one, and a press leads to /notifications/{id}.

const WAIT_MS = 500

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('push', (event) => event.waitUntil(show(event.data)))

// What the browser has opened of the message: {n, g, s, c, title?, body?}. One that cannot be read is shown all the same.
function read(data) {
  try {
    return data.json() || {}
  } catch {
    return {}
  }
}

async function show(data) {
  const m = read(data)
  // The page's own notice of the same thing has the same tag, so only one of them stays.
  const tag = m.n || m.c || 'petalbook'
  // A later notice of one thing takes the place of the earlier one, which may be another notification (`c`).
  if (m.c) {
    for (const old of await self.registration.getNotifications()) {
      if (old.tag !== tag && old.data && old.data.c === m.c) old.close()
    }
  }
  await self.registration.showNotification(m.title || m.s || 'PetalBook', {
    body: m.title ? m.body || '' : '',
    tag,
    icon: '/icon-192.png',
    data: { n: m.n || '', c: m.c || '' },
  })
  // An open page reads the bell again.
  for (const page of await windows()) page.postMessage({ type: 'pb:notices' })
}

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true })

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const n = event.notification.data && event.notification.data.n
  event.waitUntil(open(n ? '/notifications/' + encodeURIComponent(n) : '/notifications'))
})

// An open window of the app goes there itself, keeping what is typed in it; with none that answers, a new one opens.
// All are asked at once, under one limit: a browser lets a press open a window for about a second only.
async function open(path) {
  const pages = await windows()
  const rank = (page) => (page.focused ? 0 : page.visibilityState === 'visible' ? 1 : 2)
  pages.sort((a, b) => rank(a) - rank(b))
  const answered = await Promise.all(pages.map(asked))
  const best = pages.find((_, i) => answered[i])
  if (!best) return self.clients.openWindow(path)
  best.postMessage({ type: 'pb:open', path })
  return best.focus()
}

function asked(page) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const late = setTimeout(() => resolve(false), WAIT_MS)
    channel.port1.onmessage = () => {
      clearTimeout(late)
      resolve(true)
    }
    page.postMessage({ type: 'pb:ping' }, [channel.port2])
  })
}

// The browser dropped or replaced the subscription. An open page makes it again itself; with none open the worker does,
// for the owner of the old one and nobody else.
self.addEventListener('pushsubscriptionchange', (event) => event.waitUntil(renew()))

async function renew() {
  const pages = await windows()
  if (pages.length) return pages.forEach((page) => page.postMessage({ type: 'pb:resubscribe' }))
  const work = async () => {
    const owner = await ownerKept()
    if (!owner) return
    const session = await ask('/api/session')
    if (session.viewAs || !session.user || session.user.id !== owner) return
    const { key } = await ask('/api/notifications/push')
    const subscription = await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes(key),
    })
    const { endpoint, keys } = subscription.toJSON()
    const answer = await fetch('/api/notifications/push', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }),
    })
    if (!answer.ok) await subscription.unsubscribe()
  }
  return self.navigator.locks ? self.navigator.locks.request('pb.push', work) : work()
}

async function ask(path) {
  const answer = await fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
  if (!answer.ok) throw new Error(String(answer.status))
  return answer.json()
}

const bytes = (base64url) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

// Whose the subscription is, as the page noted it (src/lib/pushSubscription.ts).
function ownerKept() {
  return new Promise((resolve) => {
    const opening = self.indexedDB.open('pb.push', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('kept')
    opening.onerror = () => resolve(null)
    opening.onsuccess = () => {
      const db = opening.result
      const read = db.transaction('kept').objectStore('kept').get('owner')
      read.onsuccess = () => (db.close(), resolve(read.result || null))
      read.onerror = () => (db.close(), resolve(null))
    }
  })
}
