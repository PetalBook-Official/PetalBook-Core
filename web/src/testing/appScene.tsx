// The whole app over the fixture server, for what spans pages and accounts: signing in, the switcher, a request held
// on its way. A test calls closeApp after itself.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { addTenant } from './adminScene'
import { installFakeXhr } from './fakeXhr'
import { click, settle, type } from './harness'

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
type Held = { match: (method: string, url: string) => boolean; until: Promise<unknown> }
let held: Held | null = null
let late: Held | null = null
let restoreXhr: (() => void) | undefined

// The addresses of the held requests that were called off.
export const aborted: string[] = []

// Holds the requests that match until `until` resolves.
export function hold(match: (method: string, url: string) => boolean, until: Promise<unknown> = new Promise(() => {})) {
  held = { match, until }
}

// Holds the answers: the server answers a request that matches at once, and the answer arrives when `until` resolves.
export function holdAnswer(match: Held['match'], until: Promise<unknown>) {
  late = { match, until }
}

export async function closeApp() {
  // A message on its way out has a timer of its own, which would outlive the page.
  if (document.querySelector('[data-sonner-toast][data-removed="true"]')) await wait(250)
  if (root) await act(async () => root!.unmount())
  // A read of the preferences that failed is made again after 30 seconds, and would send what the next test wrote.
  const { syncedPrefs } = await import('@/lib/syncedPrefs')
  syncedPrefs()?.reset()
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  root = host = undefined
  held = late = null
  restoreXhr?.()
  restoreXhr = undefined
  aborted.length = 0
  vi.restoreAllMocks()
  // A page whose code is still being read would go on with it among the modules of the next test, and what asks for the
  // page there could be given it half read ("Cannot access … before initialization").
  await vi.dynamicImportSettled()
  vi.resetModules()
}

export const wait = (ms = 200) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))

// The app, signed in as the fixtures' administrator, at `path`. `signedIn`: changes the session that the sign-in made.
export async function boot(
  scene: (d: FixtureData) => void,
  path = '/',
  signedIn?: (d: FixtureData) => void,
): Promise<FixtureServer> {
  held = late = null
  restoreXhr = installFakeXhr()
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: scene })
  const answer = fixtureFetch(fx)
  globalThis.fetch = async (i, init) => {
    const url = typeof i === 'string' ? i : i instanceof URL ? i.pathname + i.search : i.url
    if (held?.match(init?.method ?? 'GET', url)) {
      const until = held.until
      await new Promise<void>((ok, no) => {
        void until.then(() => ok())
        init?.signal?.addEventListener('abort', () => {
          aborted.push(url)
          no(new DOMException('aborted', 'AbortError'))
        })
      })
    }
    const answered = answer(i, init)
    if (late?.match(init?.method ?? 'GET', url)) await Promise.all([answered, late.until])
    return answered
  }
  await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  signedIn?.(fx.data)
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

export const text = () => document.body.textContent ?? ''
export const at = () => window.location.pathname

// An organization the signed-in person administers, with a space of its own when one is named.
export function member(d: FixtureData, slug: string, name: string, space?: string) {
  const org = addTenant(d, slug, name)
  d.admin.members[org.id] = [
    {
      userId: d.auth.users[0].id,
      role: 'admin',
      via: 'created',
      state: 'active',
      emergency: false,
      joined: '2026-11-01T09:00:00Z',
    },
  ]
  if (space) sharedSpace(d, 'owner', space).tenant = org.id
  return org
}

// An organization whose terms the person has yet to agree to.
export function orgTerms(d: FixtureData) {
  const org = member(d, 'acme', 'Acme', 'Acme space')
  d.admin.tenantRules[org.id] = { 'legal.version': { value: 'v7', lower: null, inEffect: true, siteLocked: false } }
  return org
}

const switcher = () => document.querySelector<HTMLElement>('[data-slot="switcher"]')

// Chooses a place in the switcher.
export async function enter(name: string) {
  await settle(() => switcher() !== null, 'the switcher')
  await click(switcher())
  // The organizations are the menu's second step.
  const row = () => document.querySelector('[data-slot="space-org"]')
  await settle(() => row() !== null, 'the organization row')
  await click(row())
  const place = () => [...document.querySelectorAll('[data-place]')].find((e) => e.textContent?.includes(name))
  await settle(() => place() !== undefined, name)
  await click(place())
}

export async function signInAs(username: string, password: string) {
  const user = () => document.querySelector<HTMLInputElement>('input[autocomplete^="username"]:not(.sr-only)')
  const secret = () => document.querySelector<HTMLInputElement>('input[type="password"]:not(.sr-only)')
  await settle(() => at() === '/login' && user() !== null, 'the sign-in page')
  await wait()
  await type(user()!, username)
  if (!secret()) await click(document.querySelector('form button[type="submit"]'))
  await settle(() => secret() !== null, 'the password')
  await type(secret()!, password)
  await click(document.querySelector('form button[type="submit"]'))
  await settle(() => at() !== '/login', 'signed in')
}
