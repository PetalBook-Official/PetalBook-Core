// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { withAuthorizationServer } from '@/api/fixtures/data/area'
import { githubProvider } from '@/api/fixtures/data/connections'
import { rememberSpace } from '@/api/hooks'
import type { FixtureData } from '@/api/fixtures/data/model'
import { installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tk } from '@/i18n/tokens'
import SettingsRoute from './SettingsRoute'

// A section that depends on what the server offers is not listed while that is still being asked, nor is there anything in
// its place; it never shows and then disappears. The next time it is there at once, or not, as it was (lib/known).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const text = () => dialog()?.textContent ?? ''
// The space's sections are one entry until it is opened.
const spaceFold = () => document.querySelector<HTMLElement>('[data-slot="space-fold"]')
const unfold = async () => {
  if (spaceFold()?.getAttribute('aria-expanded') === 'false') await act(async () => spaceFold()!.click())
}
const navLinks = () => [...document.querySelectorAll('nav a')].map((a) => a.textContent?.trim())
// Anything in the list that is no section: a placeholder would say that something is to come.
const others = () => document.querySelectorAll('nav [data-slot="skeleton"], nav li[aria-hidden]').length
const answered = (question: string, on: boolean) =>
  settle(
    () =>
      Object.keys(localStorage).some(
        (k) => k.startsWith('pb.known.') && localStorage[k].includes(`"${question}":${on}`),
      ),
    `the answer to ${question}`,
  )
const sec = t.settingsUi.sections

// Every state of the navigation seen from now on, whatever moment it was in.
function watchNav() {
  const seen: (string | undefined)[][] = []
  const note = () => seen.push(navLinks())
  const observer = new MutationObserver(note)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  note()
  return { seen, stop: () => observer.disconnect() }
}

function held() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}

async function openHeld(entry: string, scene: (d: FixtureData) => void, hold: (url: string) => boolean) {
  const h = held()
  m = await mount(routes, {
    entries: [entry],
    signIn: true,
    fixtures: { mode: 'accounts', data: scene },
    delay: (_method, url) => (hold(url) ? h.gate : 0),
  })
  await settle(() => dialog() !== null && navLinks().includes(sec.profile), 'the settings')
  return h
}

const tokensOff = (d: FixtureData) => {
  withAuthorizationServer(d)
  d.features['tokens.access'] = false
  d.features['thirdParty.access'] = false
}

describe('sections that wait for what the server offers', () => {
  it('API tokens: not listed while the features are asked and never listed when off', async () => {
    const h = await openHeld('/settings/profile', tokensOff, (url) => url.startsWith('/api/settings'))
    expect(navLinks()).not.toContain(sec.tokens)
    expect(navLinks()).toContain(sec.preferences)
    expect(others()).toBe(0)
    const w = watchNav()
    h.release()
    await settle(() => m!.requests.some((r) => r.url === '/api/account/grants'), 'the apps asked')
    await answered('section.tokens', false)
    w.stop()
    expect(w.seen.some((s) => s.includes(sec.tokens))).toBe(false)
    expect(navLinks()).not.toContain(sec.tokens)
  })

  it('API tokens: with no authorization server (its grants answer 404) and none kept, the wait ends and it is never listed', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => {
        d.features['tokens.access'] = false
        d.features['thirdParty.access'] = false
      },
      (url) => url.startsWith('/api/settings'),
    )
    const w = watchNav()
    h.release()
    await settle(() => m!.requests.some((r) => r.url === '/api/account/grants'), 'the apps asked')
    await answered('section.tokens', false)
    w.stop()
    expect(w.seen.some((s) => s.includes(sec.tokens))).toBe(false)
    expect(navLinks()).not.toContain(sec.tokens)
  })

  it('API tokens: when on, listed once known', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => void withAuthorizationServer(d),
      (url) => url.startsWith('/api/settings'),
    )
    expect(navLinks()).not.toContain(sec.tokens)
    expect(others()).toBe(0)
    h.release()
    await settle(() => navLinks().includes(sec.tokens), 'the entry')
  })

  it('connected accounts: not listed while the platforms are asked, and never listed when none is set up', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => void githubProvider(d, 'off'),
      (url) => url === '/api/account/links',
    )
    expect(navLinks()).not.toContain(sec.connections)
    expect(others()).toBe(0)
    const w = watchNav()
    h.release()
    await answered('section.connections', false)
    w.stop()
    expect(w.seen.some((s) => s.includes(sec.connections))).toBe(false)
  })

  it('public pages: not listed while asked, and never listed when switched off', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => {
        d.spaces[0].publishing.targets = { site: false, githubPages: false }
      },
      (url) => url.endsWith('/publishing'),
    )
    await unfold()
    expect(navLinks()).not.toContain(sec.publishing)
    expect(navLinks()).toContain(sec.general)
    expect(others()).toBe(0)
    const w = watchNav()
    h.release()
    await answered('section.publishing', false)
    w.stop()
    expect(w.seen.some((s) => s.includes(sec.publishing))).toBe(false)
  })

  it('the address of an off section still says it is off, after the wait', async () => {
    const h = await openHeld(
      '/settings/connections',
      (d) => void githubProvider(d, 'off'),
      (url) => url === '/api/account/links',
    )
    h.release()
    await settle(() => text().includes(tg.account.notConfigured), 'the explanation')
    expect(navLinks()).not.toContain(sec.connections)
  })

  it('the address of the off tokens section says so, after the wait', async () => {
    const h = await openHeld('/settings/tokens', tokensOff, (url) => url.startsWith('/api/settings'))
    h.release()
    await settle(() => text().includes(tk.off), 'the explanation')
    expect(navLinks()).not.toContain(sec.tokens)
  })
})

// The answers of a first visit, and then a second one whose answers do not come: what is listed is what is remembered.
async function secondVisit(
  scene: (d: FixtureData) => void,
  hold: (url: string) => boolean,
  entry = '/settings/profile',
) {
  const h = await openHeld(entry, scene, () => false)
  h.release()
  await answered('section.connections', true)
  await answered('section.tokens', true)
  await answered('section.publishing', true)
  const space = m!.fx.data.spaces[0]!.info.id
  await m!.unmount()
  // The space this browser used last.
  rememberSpace(space)
  return openHeld(entry, scene, hold)
}
const all = (d: FixtureData) => (withAuthorizationServer(d), void githubProvider(d, 'app'))
const optional = [sec.connections, sec.tokens, sec.publishing, sec.members, sec.general]
const asksWhatIsOffered = (url: string) =>
  /^\/api\/(settings|account\/links|spaces$)/.test(url) || url.endsWith('/publishing')

describe('an address without a section', () => {
  it('goes to the first one, and the list that is there stays', async () => {
    const h = held()
    m = await mount(routes, {
      entries: ['/settings'],
      signIn: true,
      fixtures: { mode: 'accounts', data: all },
      delay: (_method, url) => (url === '/api/spaces' ? h.gate : 0),
    })
    await settle(() => navLinks().includes(sec.profile), 'the list')
    const nav = document.querySelector('nav')
    h.release()
    await settle(() => locationText().startsWith('/settings/profile'), 'the address')
    expect(document.querySelector('nav')).toBe(nav)
  })
})

describe('the next opening', () => {
  it('has the sections of last time at once, those of the space as well, before any answer', async () => {
    const h = await secondVisit(all, asksWhatIsOffered)
    await unfold()
    expect(navLinks()).toEqual(expect.arrayContaining(optional))
    const w = watchNav()
    h.release()
    await settle(() => !!spaceFold()!.textContent.replace(t.remote.spaceSettings, ''), 'the name of the space')
    w.stop()
    expect(w.seen.every((s) => optional.every((x) => s.includes(x!)))).toBe(true)
  })

  it('takes away what is not offered any more once the server says so', async () => {
    const h = await secondVisit(all, asksWhatIsOffered)
    m!.fx.data.features['tokens.access'] = false
    m!.fx.data.features['thirdParty.access'] = false
    expect(navLinks()).toContain(sec.tokens)
    h.release()
    await settle(() => !navLinks().includes(sec.tokens), 'it to go')
    expect(navLinks()).toContain(sec.connections)
  })

  it('nothing comes or goes at or above the row under the mouse until it leaves', async () => {
    const h = await secondVisit(all, asksWhatIsOffered)
    m!.fx.data.features['tokens.access'] = false
    m!.fx.data.features['thirdParty.access'] = false
    const row = [...document.querySelectorAll('nav li')].find((x) => x.textContent?.trim() === sec.organizations)!
    const nav = row.closest('nav')!
    await act(async () => void row.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })))
    h.release()
    await answered('section.tokens', false)
    expect(navLinks()).toContain(sec.tokens)
    await act(async () => void nav.dispatchEvent(new MouseEvent('pointerleave')))
    await settle(() => !navLinks().includes(sec.tokens), 'it to go')
  })
})
