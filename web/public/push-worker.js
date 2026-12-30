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
async function open(path) {
  const pages = await windows()
  const rank = (page) => (page.focused ? 0 : page.visibilityState === 'visible' ? 1 : 2)
  pages.sort((a, b) => rank(a) - rank(b))
  for (const page of pages) {
    if (await asked(page, path)) return page.focus()
  }
  return self.clients.openWindow(path)
}

function asked(page, path) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const late = setTimeout(() => resolve(false), WAIT_MS)
    channel.port1.onmessage = () => {
      clearTimeout(late)
      resolve(true)
    }
    page.postMessage({ type: 'pb:open', path }, [channel.port2])
  })
}
