// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { setLinkAddress } from '@/api/fixtures/siteLinks'
import type { SiteLink } from '@/api/types'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarLinks } from '@/components/links/SidebarLinks'
import LoginPage from '@/pages/auth/LoginPage'
import { keepHelp, lastHelp } from '@/lib/lastHelp'
import { forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { to } from '@/i18n/onboard'
import { setSite } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { barShown, entry, openApp, type PhoneApp } from '@/testing/phoneApp'

// The help at the foot of the pages before the app, and the help center in the app (docs/api.md, "Links").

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
})

const HELP = 'https://help.example.test/'
const CONTACT = 'ask@example.test'
const center = (url: string): SiteLink => ({
  id: 'help',
  kind: 'help',
  names: { 'zh-CN': '', 'en-US': '' },
  icon: '',
  url,
  places: { signIn: 'icon' },
})
const scene = (help: string, contact: string) => (d: FixtureData) => {
  setLinkAddress(d.admin.links, 'help', help)
  setSite(d, 'legal.contact', contact)
}

const page = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
  </Routes>
)
const signInPage = async (help: string, contact: string) => {
  m = await mount(page, { entries: ['/login'], fixtures: { mode: 'accounts', data: scene(help, contact) } })
  await settle(() => document.querySelector('[data-slot="auth-card"] input') !== null, 'the form')
}
const foot = () => document.querySelector<HTMLElement>('[data-slot="auth-shell"] footer')!
const helpLink = () =>
  foot().querySelector<HTMLAnchorElement>(`a[aria-label="${to.help.center}"], a[aria-label="${to.help.label}"]`)

describe('the sign-in page', () => {
  it('has a "?" beside the language and the theme that opens the help center, and no contact line', async () => {
    await signInPage(HELP, CONTACT)
    await settle(() => helpLink() !== null, 'the help button')
    expect(helpLink()!.getAttribute('href')).toBe(HELP)
    expect(helpLink()!.target).toBe('_blank')
    expect(helpLink()!.rel).toContain('noreferrer')
    // The same control as its neighbors, and after them.
    const language = foot().querySelector(`[aria-label="${t.language.label}"]`)!
    expect(helpLink()!.className).toBe(language.className)
    expect(helpLink()!.parentElement).toBe(language.parentElement)
    expect(helpLink()!.parentElement!.lastElementChild).toBe(helpLink())
    expect(document.querySelector('[data-slot="auth-contact"]')).toBeNull()
    expect(document.body.textContent).not.toContain(CONTACT)
  })

  it('leads to the contact while there is no help center', async () => {
    await signInPage('', CONTACT)
    await settle(() => helpLink() !== null, 'the help button')
    expect(helpLink()!.getAttribute('href')).toBe(`mailto:${CONTACT}`)
    expect(helpLink()!.hasAttribute('target')).toBe(false)
  })

  // It came late each time, and the two buttons beside it moved over for it.
  it('has the "?" from the first frame once the device was told of it', async () => {
    await signInPage(HELP, '')
    await settle(() => helpLink() !== null, 'the help button')
    await m!.unmount()
    m = await mount(page, { entries: ['/login'], fixtures: { mode: 'accounts', data: scene(HELP, '') } })
    // And so are the ways in that it was told of: the form does not wait either.
    expect(document.querySelector('[data-slot="auth-card"] input')).not.toBeNull()
    expect(helpLink()?.getAttribute('href')).toBe(HELP)
  })

  it('goes by the answer once it is in: another address, or none', async () => {
    keepHelp(undefined, { contact: '', links: [center(HELP)] })
    await signInPage('https://new.example.test/', '')
    await settle(() => helpLink()?.getAttribute('href') === 'https://new.example.test/', 'the new address')
    await m!.unmount()
    await signInPage('', '')
    await settle(() => helpLink() === null, 'no help button')
    expect(lastHelp()).toMatchObject({ contact: '', links: [{ kind: 'rules', url: '' }] })
  })

  it('has nothing of another organization, and no address that is not https', () => {
    keepHelp('acme', { contact: CONTACT, links: [center(HELP)] })
    expect(lastHelp('acme')?.links[0].url).toBe(HELP)
    expect(lastHelp()).toBeNull()
    keepHelp(undefined, { contact: '', links: [center('javascript:alert(1)')] })
    expect(lastHelp()).toBeNull()
  })

  it('has no "?" with neither', async () => {
    await signInPage('', '')
    expect(helpLink()).toBeNull()
    expect(foot().querySelectorAll('button, a')).toHaveLength(2)
  })
})

const sidebarLink = () => document.querySelector<HTMLAnchorElement>(`a[aria-label="${to.help.center}"]`)

describe('the help in the app', () => {
  it('has the help center at the foot of the sidebar when its address is set', async () => {
    m = await mount(<SidebarLinks />, { signIn: true, fixtures: { mode: 'accounts', data: scene(HELP, '') } })
    await settle(() => sidebarLink() !== null, 'the link')
    expect(sidebarLink()!.getAttribute('href')).toBe(HELP)
    expect(sidebarLink()!.getAttribute('target')).toBe('_blank')
  })

  it('has nothing for it without an address', async () => {
    m = await mount(<SidebarLinks />, { signIn: true, fixtures: { mode: 'accounts', data: scene('', CONTACT) } })
    await settle(() => !m!.qc.isFetching(), 'the settings')
    expect(sidebarLink()).toBeNull()
  })

  it('has it in the help group of "Me"', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: scene(HELP, '') })
    await barShown()
    await click(entry('me'))
    const row = () => document.querySelector<HTMLAnchorElement>(`[data-slot="me-page"] a[href="${HELP}"]`)
    await settle(() => row() !== null, 'the row')
    expect(row()!.textContent).toContain(to.help.center)
    expect(row()!.target).toBe('_blank')
  })
})
