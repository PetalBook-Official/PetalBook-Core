// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { addToken, withAuthorizationServer } from '@/api/fixtures/data/area'
import { githubProvider } from '@/api/fixtures/data/connections'
import type { FixtureData } from '@/api/fixtures/data/model'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { tk } from '@/i18n/tokens'
import SettingsRoute from './SettingsRoute'

// What this server cannot offer is not in the settings navigation; its address still opens the section and says why.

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
const sec = t.settingsUi.sections

async function open(entry: string, scene: (d: FixtureData) => void, wait: () => boolean) {
  m = await mount(routes, { entries: [entry], signIn: true, fixtures: { mode: 'accounts', data: scene } })
  await settle(() => dialog() !== null && navLinks().length > 0 && wait(), 'the settings')
}
const off =
  (...keys: string[]) =>
  (d: FixtureData) =>
    keys.forEach((k) => (d.features[k] = false))

describe('connected accounts', () => {
  it('are not listed when no platform is set up, and the address says so', async () => {
    await open(
      '/settings/profile',
      (d) => void githubProvider(d, 'off'),
      () => true,
    )
    await settle(() => !navLinks().includes(sec.connections), 'the entry to go')
    expect(navLinks()).toContain(sec.profile)
    await m!.unmount()
    await open(
      '/settings/connections',
      (d) => void githubProvider(d, 'off'),
      () => text().includes(tg.account.notConfigured),
    )
    expect(navLinks()).not.toContain(sec.connections)
    expect(text()).toContain(tg.account.notConfigured)
  })

  it('are listed when a platform is set up', async () => {
    await open(
      '/settings/profile',
      (d) => void githubProvider(d, 'app'),
      () => true,
    )
    await settle(() => navLinks().includes(sec.connections), 'the entry')
  })
})

describe('API tokens', () => {
  it('are not listed when tokens and connected apps are off and nothing is left to revoke', async () => {
    await open(
      '/settings/profile',
      (d) => (withAuthorizationServer(d), off('tokens.access', 'thirdParty.access')(d)),
      () => true,
    )
    await settle(
      () => !navLinks().includes(sec.tokens) && m!.requests.some((r) => r.url === '/api/account/grants'),
      'the entry to go',
    )
    await m!.unmount()
    await open(
      '/settings/tokens',
      (d) => (withAuthorizationServer(d), off('tokens.access', 'thirdParty.access')(d)),
      () => text().includes(tk.off),
    )
    expect(text()).toContain(tk.off)
  })

  it('stay listed while one is left to revoke', async () => {
    await open(
      '/settings/profile',
      (d) => (withAuthorizationServer(d), addToken(d, 'mine'), off('tokens.access', 'thirdParty.access')(d)),
      () => true,
    )
    // Wait until what decides it has been read, then look.
    await settle(
      () => m!.qc.getQueryData(['tokens']) !== undefined && m!.qc.getQueryData(['grants']) !== undefined,
      'the tokens and the apps read',
    )
    await settle(() => navLinks().includes(sec.tokens), 'the entry, once what decides it is known')
  })

  it('stay listed while tokens are on', async () => {
    await open(
      '/settings/profile',
      (d) => void withAuthorizationServer(d),
      () => true,
    )
    // The features are read: nothing says they are off.
    await settle(
      () => m!.qc.getQueriesData({ queryKey: ['settings', 'features'] }).some(([, data]) => data !== undefined),
      'the features read',
    )
    await settle(() => navLinks().includes(sec.tokens), 'the entry')
    // And nothing was asked of tokens: they are only looked at when both are off.
    expect(m!.requests.some((r) => r.url === '/api/account/tokens')).toBe(false)
  })
})
