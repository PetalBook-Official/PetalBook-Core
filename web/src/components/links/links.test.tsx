// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { AdminSiteLink, SiteLinkPlaces } from '@/api/types'
import { addSiteLink, setLinkAddress } from '@/api/fixtures/siteLinks'
import { Agreement } from '@/components/auth/Agreement'
import { UserMenu } from '@/components/layout/UserMenu'
import { SidebarLinks } from '@/components/links/SidebarLinks'
import { ReaderFrame } from '@/components/shared/ReaderFrame'
import AboutPanel from '@/components/settings/AboutPanel'
import LoginPage from '@/pages/auth/LoginPage'
import RulesPage from '@/pages/RulesPage'
import { forgetPlaces } from '@/lib/navPlaces'
import { keepHelp, lastHelp } from '@/lib/lastHelp'
import { hostNav } from '@/lib/orgHost'
import { lastLinks } from '@/lib/siteLinks'
import { tmo } from '@/i18n/moderation'
import { tnav } from '@/i18n/nav'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import MePage from '@/pages/MePage'
import { to } from '@/i18n/onboard'
import { t } from '@/i18n'
import { setSite } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted, openSubmenu } from '@/testing/harness'
import { barShown, entry, openApp, setWidth, type PhoneApp } from '@/testing/phoneApp'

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
    keepHelp(undefined, {
      contact: '',
      links: [{ id: 'rules', kind: 'rules', names, icon: '', url: RULES, places: {} }],
    })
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
  for (let i = 1; i <= n; i++) addSiteLink(d.admin.links, { id: `L${i}`, places: { menu: 'label', signIn: 'label' } })
}

const own =
  (id: string, places: SiteLinkPlaces, part: Partial<AdminSiteLink> = {}) =>
  (d: FixtureData) =>
    void addSiteLink(d.admin.links, { id, places, ...part })
const all =
  (...scenes: ((d: FixtureData) => void)[]) =>
  (d: FixtureData) =>
    scenes.forEach((s) => s(d))
const HELP = 'https://help.example.test/'
const helpAt = (places?: SiteLinkPlaces) => (d: FixtureData) => {
  setLinkAddress(d.admin.links, 'help', HELP)
  if (places) d.admin.links.links.find((l) => l.kind === 'help')!.places = places
}

const foot = () => slot('site-foot')!
// The row of the icons, in order, by their names.
const icons = () =>
  [...(slot('site-foot-icons')?.querySelectorAll('a, button') ?? [])].map((e) => e.getAttribute('aria-label'))
const named = () => [...(slot('auth-links')?.querySelectorAll('a') ?? [])].map((a) => a.textContent)

describe('the foot of the sign-in page', () => {
  it('has the icons beside the language and the theme, and those with a name in the line above', async () => {
    await open(
      '/login',
      all(
        helpAt(),
        own('Status', { signIn: 'icon' }),
        own('Desk', { signIn: 'label' }),
        own('inside', { menu: 'label' }),
      ),
    )
    await settle(() => named().length > 0, 'the links')
    expect(named()).toEqual(['Desk'])
    expect(icons()).toEqual([t.language.label, t.theme.toggle, to.help.center, 'Status'])
    const a = slot('site-foot-icons')!.querySelector<HTMLAnchorElement>('a[aria-label="Status"]')!
    expect(a.title).toBe('Status')
    expect(a.textContent).toBe('')
    expect(a.target).toBe('_blank')
    expect(a.rel).toContain('noreferrer')
    // The same control as the ones beside it.
    expect(a.className).toBe(slot('site-foot-icons')!.querySelector(`[aria-label="${t.language.label}"]`)!.className)
  })

  it('obeys the help center`s own places: with its name, or not at all', async () => {
    await open('/login', helpAt({ signIn: 'label' }))
    await settle(() => named().length > 0, 'the line')
    expect(named()).toEqual([to.help.center])
    expect(icons()).toHaveLength(2)
    await m!.unmount()
    localStorage.clear()
    await open(
      '/login',
      all(helpAt({ menu: 'label' }), own('Desk', { signIn: 'label' }), (d) =>
        setSite(d, 'legal.contact', 'ask@example.test'),
      ),
    )
    await settle(() => named().length > 0, 'the line')
    expect(named()).toEqual(['Desk'])
    expect(icons()).toHaveLength(2)
  })

  it('has one row of icons, the others behind a button at its end', async () => {
    await open('/login', (d) => {
      for (let i = 1; i <= 10; i++) addSiteLink(d.admin.links, { id: `I${i}`, places: { signIn: 'icon' } })
    })
    await settle(() => icons().length > 2, 'the icons')
    expect(icons()).toEqual([t.language.label, t.theme.toggle, 'I1', 'I2', 'I3', tnav.moreLinks])
    await click(slot('site-foot-icons')!.querySelector(`[aria-label="${tnav.moreLinks}"]`))
    await settle(() => items().length > 0, 'the menu')
    expect(items().map((e) => e.textContent)).toEqual(['I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'I10'])
  })

  it('shows four icons rather than three and a button', async () => {
    await open('/login', (d) => {
      for (let i = 1; i <= 4; i++) addSiteLink(d.admin.links, { id: `I${i}`, places: { signIn: 'icon' } })
    })
    await settle(() => icons().length > 2, 'the icons')
    expect(icons().slice(2)).toEqual(['I1', 'I2', 'I3', 'I4'])
  })

  it('has a few of many names, the others in a menu', async () => {
    await open('/login', many(20))
    await settle(() => named().length > 0, 'the links')
    expect(named()).toEqual(['L1', 'L2', 'L3'])
    await click(slot('auth-links')!.querySelector('button'))
    await settle(() => items().length > 0, 'the menu')
    expect(items()).toHaveLength(17)
  })
})

describe('a shared page opened by its link', () => {
  const at = async (data: (d: FixtureData) => void, signIn: boolean) => {
    m = await mount(
      <ReaderFrame title="x" back="/l/x">
        <p>text</p>
      </ReaderFrame>,
      { signIn, fixtures: { mode: 'accounts', data } },
    )
    await settle(() => !m!.qc.isFetching(), 'the answers')
  }
  const scene = all(helpAt({ shared: 'icon' }), own('Desk', { shared: 'label' }), own('Door', { signIn: 'label' }))

  it('has at its foot those that are for it, for somebody who is not signed in', async () => {
    await at(scene, false)
    await settle(() => slot('site-foot') !== null && named().length > 0 && icons().length > 0, 'the foot')
    expect(named()).toEqual(['Desk'])
    expect(icons()).toEqual([to.help.center])
    expect(foot().textContent).not.toContain('Door')
  })

  it('has no foot for somebody signed in', async () => {
    await at(scene, true)
    expect(slot('site-foot')).toBeNull()
  })

  it('has no foot without a link for it', async () => {
    await at(helpAt(), false)
    expect(slot('site-foot')).toBeNull()
  })
})

describe('the foot of the sidebar', () => {
  const at = async (...scenes: ((d: FixtureData) => void)[]) => {
    m = await mount(<SidebarLinks />, { signIn: true, fixtures: { mode: 'accounts', data: all(...scenes) } })
    await settle(() => !m!.qc.isFetching(), 'the settings')
  }
  const names = () => [...document.querySelectorAll('a, button')].map((e) => e.getAttribute('aria-label'))
  const sidebar = (id: string) => own(id, { sidebar: 'icon' })

  it('has a link as an icon that opens its address, called and explained by its name', async () => {
    await at(sidebar('Status'), own('Desk', { menu: 'label' }))
    await settle(() => names().length > 0, 'the link')
    expect(names()).toEqual(['Status'])
    const a = document.querySelector<HTMLAnchorElement>('a')!
    expect(a.title).toBe('Status')
    expect(a.textContent).toBe('')
    expect(a.href).toBe('https://status.example.test/')
    expect(a.target).toBe('_blank')
    expect(a.rel).toContain('noreferrer')
  })

  it('has the help center there by itself', async () => {
    await at(helpAt())
    await settle(() => names().length > 0, 'the link')
    expect(names()).toEqual([to.help.center])
  })

  it('has two as icons', async () => {
    await at(sidebar('A'), sidebar('B'))
    await settle(() => names().length > 0, 'the links')
    expect(names()).toEqual(['A', 'B'])
  })

  it('has one icon of more, and the others behind "…"', async () => {
    await at(...['A', 'B', 'C', 'D', 'E'].map(sidebar))
    await settle(() => names().length > 0, 'the links')
    expect(names()).toEqual(['A', tnav.moreLinks])
    await click(document.querySelector(`[aria-label="${tnav.moreLinks}"]`))
    await settle(() => items().length > 0, 'the menu')
    expect(items().map((e) => e.textContent)).toEqual(['B', 'C', 'D', 'E'])
  })

  it('has nothing without a link for it', async () => {
    await at(own('Desk', { menu: 'label' }))
    expect(names()).toEqual([])
  })
})

it('the content rules without an address lead to /rules from the foot of a page too', async () => {
  await open('/login', (d) => {
    d.admin.links.links.find((l) => l.kind === 'rules')!.places = { signIn: 'icon' }
  })
  const rules = () => document.querySelector(`[data-slot="site-foot-icons"] a[aria-label="${tmo.rules.title}"]`)
  await settle(() => rules() !== null, 'the icon')
  expect(rules()!.getAttribute('href')).toBe('/rules')
})

describe('the account menu`s help', () => {
  const words = () => items().map((e) => e.textContent)
  const submenu = async (data: (d: FixtureData) => void) => {
    m = await mount(<UserMenu />, { signIn: true, fixtures: { mode: 'accounts', data } })
    const button = () => document.querySelector(`[aria-label^="${t.userMenu.label}"]`)
    await settle(() => button() !== null, 'the button')
    await settle(() => !m!.qc.isFetching(), 'the settings')
    await click(button())
    await settle(() => items().length > 0, 'the menu')
    const top = words()
    await openSubmenu(items().find((e) => e.textContent === to.help.label))
    await settle(() => items().length > top.length, 'the submenu')
    return { top, sub: words().slice(top.length) }
  }

  it('holds the tour, the guide, the notes for administrators and the contact, with no links at all', async () => {
    const { top, sub } = await submenu((d) => {
      d.admin.links.links.find((l) => l.kind === 'rules')!.places = {}
      setSite(d, 'legal.contact', 'ask@example.test')
    })
    for (const w of [to.help.tour, to.help.repo, to.help.admin, tmo.contact.label]) {
      expect(sub).toContain(w)
      expect(top).not.toContain(w)
    }
  })
})

describe('About', () => {
  it('About has those that are for it', async () => {
    m = await mount(<AboutPanel />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: all(own('Imprint', { about: 'label' }), own('Desk', { menu: 'label' })) },
    })
    const row = (name: string) =>
      [...document.querySelectorAll('[data-slot="about"] a')].find((a) => a.textContent === name)
    await settle(() => row('Imprint') !== undefined, 'the row')
    expect(row(tmo.rules.title)).toBeDefined()
    expect(row('Desk')).toBeUndefined()
  })

  it('"Me" has a link once that is in both', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, {
      data: all(own('Both', { menu: 'label', sidebar: 'icon' }), own('Guide', { sidebar: 'icon' })),
    })
    await barShown()
    await click(entry('me'))
    const rows = () => [...document.querySelectorAll('[data-slot="me-page"] a[href$=".example.test/"]')]
    await settle(() => rows().length > 0, 'the rows')
    expect(rows().map((r) => r.textContent)).toEqual(['Both', 'Guide'])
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

it('About opens the tour where there is no account menu, and only there', async () => {
  const tour = () =>
    [...document.querySelectorAll('[data-slot="about"] button')].find((b) => b.textContent === to.help.tour)
  m = await mount(<AboutPanel />, { fixtures: { mode: 'single' } })
  await settle(() => tour() !== undefined, 'the row')
  await m.unmount()
  m = await mount(<AboutPanel />, { signIn: true, fixtures: { mode: 'accounts' } })
  await settle(() => !m!.qc.isFetching(), 'the answers')
  expect(tour()).toBeUndefined()
})

describe('the link to download the apps', () => {
  const APPS = 'https://get.example.test/download/'
  const BESIDE = 'https://beside.example.test/'
  // In every place a link can have.
  const everywhere = (d: FixtureData) => {
    setLinkAddress(d.admin.links, 'apps', APPS)
    d.admin.links.links.find((l) => l.kind === 'apps')!.places = {
      menu: 'label',
      sidebar: 'icon',
      about: 'label',
      signIn: 'icon',
      shared: 'label',
    }
    // One beside it in the same places, which shows that they were drawn.
    addSiteLink(d.admin.links, {
      id: 'beside',
      url: BESIDE,
      places: { menu: 'label', sidebar: 'icon', about: 'label', signIn: 'icon', shared: 'label' },
    })
  }
  let media: typeof window.matchMedia
  beforeEach(() => void (media = window.matchMedia))
  let shell: FakeShell | undefined
  afterEach(() => {
    shell?.remove()
    shell = undefined
    window.matchMedia = media
    window.innerWidth = 1024
  })

  const found = () =>
    [...document.querySelectorAll<HTMLAnchorElement>('a, [role="menuitem"]')].filter(
      (a) => a.getAttribute('href') === APPS,
    )
  const shared = (
    <ReaderFrame title="x" back="/l/x">
      <p>text</p>
    </ReaderFrame>
  )
  type Surface = [name: string, signIn: boolean, show: (data: (d: FixtureData) => void) => Promise<void>]
  const mounted =
    (page: React.ReactNode, signIn: boolean, entries?: string[]) => async (data: (d: FixtureData) => void) => {
      m = await mount(page, { signIn, entries, fixtures: { mode: 'accounts', data } })
      await settle(() => !m!.qc.isFetching(), 'the answers')
    }
  const surfaces: Surface[] = [
    [
      'the account menu',
      true,
      async (data) => {
        await mounted(<UserMenu />, true)(data)
        const button = () => document.querySelector(`[aria-label^="${t.userMenu.label}"]`)
        await settle(() => button() !== null, 'the button')
        await click(button())
        await settle(() => items().length > 0, 'the menu')
      },
    ],
    ['the foot of the sidebar', true, mounted(<SidebarLinks />, true)],
    ['About', true, mounted(<AboutPanel />, true)],
    [
      '"Me"',
      true,
      async (data) => {
        setWidth(390)
        await mounted(<MePage />, true, ['/me'])(data)
        await settle(() => slot('me-page') !== null, 'the page')
      },
    ],
    [
      'the sign-in page',
      false,
      async (data) => {
        await mounted(routes, false, ['/login'])(data)
        await settle(() => slot('site-foot') !== null, 'the foot')
      },
    ],
    ['a shared page', false, mounted(shared, false)],
  ]

  for (const [name, , show] of surfaces) {
    it(`is in ${name} of a browser`, async () => {
      await show(everywhere)
      await settle(() => found().length > 0, 'the link')
      expect(found()).toHaveLength(1)
    })

    for (const platform of ['desktop', 'ios', 'android'] as const)
      it(`is never in ${name} of an app (${platform})`, async () => {
        shell = installFakeShell({ platform, place: 'account' })
        await show(everywhere)
        await settle(() => document.querySelector(`[href="${BESIDE}"]`) !== null, 'the other link')
        expect(found()).toHaveLength(0)
        expect(document.body.innerHTML).not.toContain(to.help.apps)
      })
  }

  // A newer server's: an app that is not updated meets it.
  const newer = (d: FixtureData) => {
    everywhere(d)
    d.admin.links.links.find((l) => l.id === 'apps')!.kind = 'changelog' as 'own'
  }
  for (const [name, , show] of surfaces)
    it(`of a kind this build does not know is left out of ${name}`, async () => {
      await show(newer)
      await settle(() => document.querySelector(`[href="${BESIDE}"]`) !== null, 'the other link')
      expect(found()).toHaveLength(0)
    })

  it('is not shown anywhere without an address', async () => {
    await surfaces[0]![2](() => {})
    expect(items().map((e) => e.textContent)).not.toContain(to.help.apps)
    await m!.unmount()
    await surfaces[4]![2](() => {})
    expect(icons()).not.toContain(to.help.apps)
  })

  it('is an icon called by its name at the foot of the sign-in page', async () => {
    await open('/login', (d) => setLinkAddress(d.admin.links, 'apps', APPS))
    await settle(() => icons().includes(to.help.apps), 'the icon')
    expect(icons()).toEqual([t.language.label, t.theme.toggle, to.help.apps])
  })

  // What was said last is drawn before an answer: the same rule holds for it.
  it('is not taken into an app from what a browser would remember', async () => {
    const names = { 'zh-CN': '', 'en-US': '' }
    const links = [
      { id: 'apps', kind: 'apps' as const, names, icon: '', url: APPS, places: { signIn: 'icon' as const } },
    ]
    keepHelp(undefined, { contact: '', links })
    shell = installFakeShell({ platform: 'desktop', place: 'account' })
    await open('/login', everywhere)
    expect(found()).toHaveLength(0)
  })
})
