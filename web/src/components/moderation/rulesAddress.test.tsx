// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { Agreement } from '@/components/auth/Agreement'
import { UserMenu } from '@/components/layout/UserMenu'
import AboutPanel from '@/components/settings/AboutPanel'
import RulesPage from '@/pages/RulesPage'
import { forgetPlaces } from '@/lib/navPlaces'
import { keepHelp, lastHelp } from '@/lib/lastHelp'
import { hostNav } from '@/lib/orgHost'
import { tmo } from '@/i18n/moderation'
import { t } from '@/i18n'
import { addTenant, ownRule, setSite } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { barShown, entry, openApp, type PhoneApp } from '@/testing/phoneApp'

// Where the links to the content rules lead (`legal.rulesUrl`): the operator's page when one is set, else /rules.

const RULES = 'https://docs.example.test/content-rules/'

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})

let m: FxMounted | undefined
let app: PhoneApp | undefined
afterEach(async () => {
  await m?.unmount()
  await app?.close()
  m = app = undefined
  vi.restoreAllMocks()
})

const scene = (url: string) => (d: FixtureData) => setSite(d, 'legal.rulesUrl', url)
const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
const forwards = () => vi.spyOn(hostNav, 'replace').mockImplementation(() => undefined)

const routes = (
  <Routes>
    <Route path="/rules" element={<RulesPage />} />
    <Route
      path="/register"
      element={<Agreement termsUrl="" privacyUrl="" checked={false} onChange={() => undefined} />}
    />
  </Routes>
)
const open = async (path: string, data: (d: FixtureData) => void, signIn = false) => {
  m = await mount(routes, { entries: [path], signIn, fixtures: { mode: 'accounts', data } })
}

describe('/rules with an address set', () => {
  for (const signIn of [false, true])
    it(`forwards there without a history entry, ${signIn ? 'signed in' : 'signed out'}`, async () => {
      const replace = forwards()
      const assign = vi.spyOn(hostNav, 'assign').mockImplementation(() => undefined)
      await open('/rules', scene(RULES), signIn)
      await settle(() => replace.mock.calls.length > 0, 'the forwarding')
      expect(replace).toHaveBeenCalledWith(RULES)
      expect(assign).not.toHaveBeenCalled()
      expect(slot('content-rules')).toBeNull()
    })

  it("goes to the organization's own address", async () => {
    const replace = forwards()
    await open('/rules?tenant=acme', (d) => {
      scene(RULES)(d)
      ownRule(d, addTenant(d, 'acme', 'Acme').id, 'legal.rulesUrl', { value: 'https://acme.example.test/rules' })
    })
    await settle(() => replace.mock.calls.length > 0, 'the forwarding')
    expect(replace.mock.calls).toEqual([['https://acme.example.test/rules']])
  })

  // What the device was told last time may be out of date, and a forwarding cannot be taken back.
  it('goes by the answer, not by what was remembered', async () => {
    const replace = forwards()
    keepHelp(undefined, { contact: '', helpUrl: '', rulesUrl: RULES })
    await open('/rules', scene(''))
    await settle(() => slot('content-rules') !== null, 'the rules')
    expect(replace).not.toHaveBeenCalled()
  })

  it('shows nothing of the built-in page before it is known', async () => {
    forwards()
    await open('/rules', scene(RULES))
    expect(slot('content-rules')).toBeNull()
  })
})

describe('the box at sign-up', () => {
  const href = () => slot('agreement')?.querySelector('a')?.getAttribute('href')

  it('names the address, and the device remembers it for the first frame', async () => {
    await open('/register', scene(RULES))
    await settle(() => href() === RULES, 'the address')
    expect(slot('agreement')!.querySelector('a')!.target).toBe('_blank')
    await settle(() => lastHelp()?.rulesUrl === RULES, 'kept')
    await m!.unmount()
    await open('/register', scene(RULES))
    expect(href()).toBe(RULES)
  })

  it('names /rules without one', async () => {
    await open('/register', scene(''))
    await settle(() => slot('agreement') !== null, 'the box')
    expect(href()).toBe('/rules')
  })

  it('has no remembered address that is not https', () => {
    keepHelp(undefined, { contact: '', helpUrl: '', rulesUrl: 'javascript:alert(1)' })
    expect(lastHelp()).toBeNull()
  })
})

describe('the entry in the app', () => {
  const item = () => [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === tmo.rules.title)

  for (const [url, want] of [
    [RULES, RULES],
    ['', '/rules'],
  ])
    it(`of the account menu leads to ${want}`, async () => {
      m = await mount(<UserMenu />, { signIn: true, fixtures: { mode: 'accounts', data: scene(url) } })
      const button = () => document.querySelector(`[aria-label^="${t.userMenu.label}"]`)
      await settle(() => button() !== null, 'the button')
      await settle(() => !m!.qc.isFetching(), 'the settings')
      await click(button())
      await settle(() => item() !== undefined, 'the item')
      expect(item()!.getAttribute('href')!.split('?')[0]).toBe(want)
      expect(item()!.getAttribute('target')).toBe('_blank')
    })

  it('of "Me" leads there', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: scene(RULES) })
    await barShown()
    await click(entry('me'))
    const row = () => document.querySelector<HTMLAnchorElement>(`[data-slot="me-page"] a[href="${RULES}"]`)
    await settle(() => row() !== null, 'the row')
    expect(row()!.textContent).toContain(tmo.rules.title)
    expect(row()!.target).toBe('_blank')
  })
})

describe('About', () => {
  it('leads there too', async () => {
    m = await mount(<AboutPanel />, { signIn: true, fixtures: { mode: 'accounts', data: scene(RULES) } })
    const row = () => document.querySelector<HTMLAnchorElement>(`a[href="${RULES}"]`)
    await settle(() => row() !== null, 'the row')
    expect(row()!.textContent).toContain(tmo.rules.title)
  })
})
