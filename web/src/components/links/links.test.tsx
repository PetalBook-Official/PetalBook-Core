// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addSiteLink, setLinkAddress } from '@/api/fixtures/siteLinks'
import { Agreement } from '@/components/auth/Agreement'
import { UserMenu } from '@/components/layout/UserMenu'
import AboutPanel from '@/components/settings/AboutPanel'
import LoginPage from '@/pages/auth/LoginPage'
import RulesPage from '@/pages/RulesPage'
import { forgetPlaces } from '@/lib/navPlaces'
import { keepHelp, lastHelp } from '@/lib/lastHelp'
import { hostNav } from '@/lib/orgHost'
import { lastLinks } from '@/lib/siteLinks'
import { tmo } from '@/i18n/moderation'
import { tnav } from '@/i18n/nav'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { barShown, entry, openApp, type PhoneApp } from '@/testing/phoneApp'

// Where the site's links are (docs/api.md, "Links"): the account menu, "Me", About, the sign-in page and the box at
// sign-up, and where /rules leads.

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

const rulesAt = (url: string) => (d: FixtureData) => setLinkAddress(d.admin.links, 'rules', url)
const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const forwards = () => vi.spyOn(hostNav, 'replace').mockImplementation(() => undefined)

const routes = (
  <Routes>
    <Route path="/rules" element={<RulesPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route
      path="/register"
      element={<Agreement termsUrl="" privacyUrl="" checked={false} onChange={() => undefined} />}
    />
  </Routes>
)
const open = async (path: string, data: (d: FixtureData) => void, signIn = false) => {
  m = await mount(routes, { entries: [path], signIn, fixtures: { mode: 'accounts', data } })
}

describe('/rules with an address', () => {
  for (const signIn of [false, true])
    it(`forwards there without a history entry, ${signIn ? 'signed in' : 'signed out'}`, async () => {
      const replace = forwards()
      await open('/rules', rulesAt(RULES), signIn)
      expect(slot('content-rules')).toBeNull()
      await settle(() => replace.mock.calls.length > 0, 'the forwarding')
      expect(replace).toHaveBeenCalledWith(RULES)
      expect(slot('content-rules')).toBeNull()
    })

  // What the device was told last time may be out of date, and a forwarding cannot be taken back.
  it('goes by the answer, not by what was remembered', async () => {
    const replace = forwards()
    const names = { 'zh-CN': '', 'en-US': '' }
    keepHelp(undefined, { contact: '', links: [{ id: 'rules', kind: 'rules', names, icon: '', url: RULES }] })
    await open('/rules', rulesAt(''))
    await settle(() => slot('content-rules') !== null, 'the rules')
    expect(replace).not.toHaveBeenCalled()
  })
})

describe('the box at sign-up', () => {
  const href = () => slot('agreement')?.querySelector('a')?.getAttribute('href')

  it('names the address, and the device remembers it for the first frame', async () => {
    await open('/register', rulesAt(RULES))
    await settle(() => href() === RULES, 'the address')
    await settle(() => lastHelp()?.links.some((l) => l.url === RULES) === true, 'kept')
    await m!.unmount()
    await open('/register', rulesAt(RULES))
    expect(href()).toBe(RULES)
  })

  it('names /rules without one', async () => {
    await open('/register', rulesAt(''))
    await settle(() => slot('agreement') !== null, 'the box')
    expect(href()).toBe('/rules')
  })
})

const many = (n: number) => (d: FixtureData) => {
  for (let i = 1; i <= n; i++) addSiteLink(d.admin.links, { id: `L${i}`, places: ['menu', 'signIn'] })
}

describe('the sign-in page', () => {
  const links = () => [...(slot('auth-links')?.querySelectorAll('a') ?? [])].map((a) => a.textContent)

  it('has those that are for it, in a new tab, and not the rules', async () => {
    await open('/login', (d) => {
      many(1)(d)
      addSiteLink(d.admin.links, { id: 'inside', places: ['menu'] })
    })
    await settle(() => links().length > 0, 'the links')
    expect(links()).toEqual(['L1'])
    const a = slot('auth-links')!.querySelector('a')!
    expect(a.target).toBe('_blank')
    expect(a.rel).toContain('noreferrer')
  })

  it('has a few of many, the others in a menu', async () => {
    await open('/login', many(20))
    await settle(() => links().length > 0, 'the links')
    expect(links()).toEqual(['L1', 'L2', 'L3'])
    await click(slot('auth-links')!.querySelector('button'))
    await settle(() => items().length > 0, 'the menu')
    expect(items()).toHaveLength(17)
  })
})

describe('the account menu', () => {
  const openMenu = async (data: (d: FixtureData) => void) => {
    m = await mount(<UserMenu />, { signIn: true, fixtures: { mode: 'accounts', data } })
    const button = () => document.querySelector(`[aria-label^="${t.userMenu.label}"]`)
    await settle(() => button() !== null, 'the button')
    await settle(() => !m!.qc.isFetching(), 'the settings')
    await click(button())
    await settle(() => items().length > 0, 'the menu')
  }
  const item = (words: string) => items().find((e) => e.textContent === words)

  for (const [url, want] of [
    [RULES, RULES],
    ['', '/rules'],
  ])
    it(`has the rules, at ${want}`, async () => {
      await openMenu(rulesAt(url))
      expect(item(tmo.rules.title)!.getAttribute('href')!.split('?')[0]).toBe(want)
      expect(item(tmo.rules.title)!.getAttribute('target')).toBe('_blank')
    })

  it('has them in their order, the sixth and later behind one entry', async () => {
    await openMenu(many(8))
    const words = items().map((e) => e.textContent)
    const from = words.indexOf(tmo.rules.title)
    expect(words.slice(from, from + 6)).toEqual([tmo.rules.title, 'L1', 'L2', 'L3', 'L4', tnav.moreLinks])
    expect(item('L5')).toBeUndefined()
  })

  it('remembers them for the next start', async () => {
    await openMenu(many(1))
    await settle(() => lastLinks() !== null, 'kept')
    expect(lastLinks()!.map((l) => l.id)).toEqual(['rules', 'L1'])
  })
})

it('"Me" has five of many and shows the others on request', async () => {
  app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: many(8) })
  await barShown()
  await click(entry('me'))
  const rows = () => document.querySelectorAll('[data-slot="me-page"] a[href$=".example.test/"]')
  await settle(() => rows().length > 0, 'the rows')
  expect(rows()).toHaveLength(4)
  const all = [...document.querySelectorAll('[data-slot="me-page"] button')].find(
    (b) => b.textContent === tnav.allLinks(9),
  )
  await click(all)
  await settle(() => rows().length === 8, 'all of them')
})

it('About leads to the rules too', async () => {
  m = await mount(<AboutPanel />, { signIn: true, fixtures: { mode: 'accounts', data: rulesAt(RULES) } })
  const row = () => document.querySelector<HTMLAnchorElement>(`a[href="${RULES}"]`)
  await settle(() => row() !== null, 'the row')
  expect(row()!.textContent).toContain(tmo.rules.title)
})
