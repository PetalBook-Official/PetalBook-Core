// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { withAuthorizationServer } from '@/api/fixtures/data/area'
import { githubProvider } from '@/api/fixtures/data/connections'
import type { FixtureData } from '@/api/fixtures/data/model'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tk } from '@/i18n/tokens'
import SettingsRoute from './SettingsRoute'

// A section that depends on what the server offers is not listed as available while that is still being asked: it
// is a placeholder row until known, and then it is listed or gone. It never shows and then disappears.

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
const navLinks = () => [...document.querySelectorAll('nav a')].map((a) => a.textContent?.trim())
const placeholders = () => document.querySelectorAll('nav [data-slot="nav-pending"]').length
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
  d.features['features.tokens'] = false
  d.features['features.mcp'] = false
}

describe('sections that wait for what the server offers', () => {
  it('API tokens: not listed while the features are asked, a placeholder instead, and never listed when off', async () => {
    const h = await openHeld('/settings/profile', tokensOff, (url) => url.startsWith('/api/settings'))
    expect(navLinks()).not.toContain(sec.tokens)
    expect(navLinks()).toContain(sec.preferences)
    expect(placeholders()).toBeGreaterThan(0)
    const w = watchNav()
    h.release()
    await settle(() => m!.requests.some((r) => r.url === '/api/account/grants'), 'the apps asked')
    await settle(() => placeholders() === 0, 'the placeholders to go')
    w.stop()
    expect(w.seen.some((s) => s.includes(sec.tokens))).toBe(false)
    expect(navLinks()).not.toContain(sec.tokens)
  })

  it('API tokens: with no authorization server (its grants answer 404) and none kept, the wait ends and it is never listed', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => {
        d.features['features.tokens'] = false
        d.features['features.mcp'] = false
      },
      (url) => url.startsWith('/api/settings'),
    )
    const w = watchNav()
    h.release()
    await settle(() => m!.requests.some((r) => r.url === '/api/account/grants'), 'the apps asked')
    await settle(() => placeholders() === 0, 'the placeholders to go')
    w.stop()
    expect(w.seen.some((s) => s.includes(sec.tokens))).toBe(false)
    expect(navLinks()).not.toContain(sec.tokens)
  })

  it('API tokens: when on, listed once known (a placeholder holds the row until then)', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => void withAuthorizationServer(d),
      (url) => url.startsWith('/api/settings'),
    )
    expect(navLinks()).not.toContain(sec.tokens)
    expect(placeholders()).toBeGreaterThan(0)
    h.release()
    await settle(() => navLinks().includes(sec.tokens), 'the entry')
    expect(placeholders()).toBe(0)
  })

  it('connected accounts: not listed while the platforms are asked, and never listed when none is set up', async () => {
    const h = await openHeld(
      '/settings/profile',
      (d) => void githubProvider(d, 'off'),
      (url) => url === '/api/account/links',
    )
    expect(navLinks()).not.toContain(sec.connections)
    expect(placeholders()).toBeGreaterThan(0)
    const w = watchNav()
    h.release()
    await settle(() => placeholders() === 0, 'the placeholders to go')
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
    expect(navLinks()).not.toContain(sec.publishing)
    expect(navLinks()).toContain(sec.general)
    expect(placeholders()).toBeGreaterThan(0)
    const w = watchNav()
    h.release()
    await settle(() => placeholders() === 0, 'the placeholders to go')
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
