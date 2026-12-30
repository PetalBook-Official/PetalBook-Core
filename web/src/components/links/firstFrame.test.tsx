// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addSiteLink } from '@/api/fixtures/siteLinks'
import { useChangeLinks, useSiteLinkList } from '@/api/siteLinks'
import { UserMenu } from '@/components/layout/UserMenu'
import { LinkIcon } from '@/components/links/LinkIcon'
import { SidebarLinks } from '@/components/links/SidebarLinks'
import { ReaderFrame } from '@/components/shared/ReaderFrame'
import AboutPanel from '@/components/settings/AboutPanel'
import { SidebarProvider } from '@/components/ui/sidebar'
import LoginPage from '@/pages/auth/LoginPage'
import MePage from '@/pages/MePage'
import { keys } from '@/api/hooks'
import { featuresKey } from '@/lib/features'
import { keepHelp, lastHelp } from '@/lib/lastHelp'
import { staysHere } from '@/lib/leftBehind'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'
import { forgetPlaces } from '@/lib/navPlaces'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'

// The site's links do not come late each time: what the device was told last is drawn from the first frame, and the
// same answer again changes nothing.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
})

let m: FxMounted | undefined
let wide: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  wide?.()
  wide = undefined
})

function narrow(): () => void {
  const media = window.matchMedia
  setWidth(390)
  return () => {
    window.matchMedia = media
    window.innerWidth = 1024
  }
}

const NAME = 'Status'
const scene = (d: FixtureData) =>
  void addSiteLink(d.admin.links, {
    id: NAME,
    names: { 'zh-CN': '', 'en-US': NAME },
    url: 'https://status.example.test/',
    places: { menu: 'label', sidebar: 'icon', about: 'label', signIn: 'icon', shared: 'label' },
  })

const held = () => {
  let release = () => {}
  const gate = new Promise<void>((done) => void (release = done))
  return { gate, release: () => release() }
}
const link = () =>
  [...document.querySelectorAll<HTMLAnchorElement>('a')].find(
    (a) => a.getAttribute('href') === 'https://status.example.test/',
  )

// Once with an answer, so the device knows; then again with a server that does not answer until it is let.
async function twice(page: ReactNode, waitsFor: string, signIn: boolean) {
  const fixtures = { mode: 'accounts' as const, data: scene }
  const entries = ['/login']
  m = await mount(page, { signIn, fixtures, entries })
  await settle(() => localStorage.getItem(signIn ? 'pb.links' : 'pb.help') !== null, 'remembered')
  await settle(() => !m!.qc.isFetching(), 'the answers')
  await m.unmount()
  const h = held()
  m = await mount(page, {
    signIn,
    fixtures,
    entries,
    delay: (_method, url) => (url.startsWith(waitsFor) ? h.gate : 0),
  })
  return h.release
}

// What is known is drawn a moment after the query has it.
const drawn = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const person = async () => {
  await settle(() => m!.qc.getQueryData(['session']) !== undefined, 'the person')
  await drawn()
}

async function unchanged(release: () => void) {
  const before = link()!
  const inside = before.firstElementChild
  await act(async () => release())
  await settle(() => !m!.qc.isFetching(), 'the answer')
  expect(link()).toBe(before)
  expect(before.firstElementChild).toBe(inside)
}

describe('with the links of last time and a server that has not answered', () => {
  it('has them at the foot of the sidebar at the first render', async () => {
    const page = <SidebarLinks />
    const release = await twice(page, '/api/settings', true)
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'asked')
    expect(link()).toBeDefined()
    await unchanged(release)
  })

  it('has them in the account menu as it opens', async () => {
    const button = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"]')
    const release = await twice(<UserMenu />, '/api/settings', true)
    await settle(() => button() !== null, 'the button')
    await drawn()
    await click(button())
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    expect(link()).toBeDefined()
    await unchanged(release)
  })

  it('has them on "Me" at the first render', async () => {
    wide = narrow()
    const page = (
      <SidebarProvider>
        <MePage />
      </SidebarProvider>
    )
    const release = await twice(page, '/api/settings', true)
    await person()
    expect(link()).toBeDefined()
    await unchanged(release)
  })

  it('has them in About at the first render', async () => {
    const release = await twice(<AboutPanel />, '/api/settings', true)
    // (The page is opened only once the person is known.)
    await person()
    expect(link()).toBeDefined()
    await unchanged(release)
  })

  // The page that waits for its answer gives way to the page, which draws the same foot; from then on it is left alone.
  it('has them at the foot of the sign-in page at the first render', async () => {
    const release = await twice(<LoginPage />, '/api/auth/providers', false)
    expect(link()).toBeDefined()
    const foot = () => document.querySelector('[data-slot="site-foot"]')!.outerHTML.replace(/ id="[^"]*"/g, '')
    const before = foot()
    await act(async () => release())
    await settle(() => !m!.qc.isFetching(), 'the answer')
    await drawn()
    expect(foot()).toBe(before)
    const node = link()!
    await act(async () => void (await m!.qc.refetchQueries({ queryKey: keys.providers })))
    await drawn()
    expect(link()).toBe(node)
  })

  it('has them under a shared page at the first render', async () => {
    const page = (
      <ReaderFrame title="x" back="/l/x">
        <p>text</p>
      </ReaderFrame>
    )
    const release = await twice(page, '/api/auth/providers', false)
    await settle(() => document.querySelector('[data-slot="reader-foot"]') !== null, 'the frame')
    expect(link()).toBeDefined()
    await unchanged(release)
  })

  // Before the session is known the page cannot say whose host it is on.
  it('has the links of an organization`s page before it is known whose the page is', () => {
    const rules = { id: 'rules', kind: 'rules' as const, names: { 'zh-CN': '', 'en-US': '' }, icon: '', url: '' }
    keepHelp('acme', { contact: 'a@example.test', links: [{ ...rules, places: { signIn: 'label' } }] })
    expect(lastHelp(undefined, true)).toMatchObject({ contact: 'a@example.test', links: [{ id: 'rules' }] })
    expect(lastHelp()).toBeNull()
  })
})

describe('the picture of a link', () => {
  const uncommon = (d: FixtureData) => {
    scene(d)
    d.admin.links.links.find((l) => l.id === NAME)!.icon = 'activity'
  }
  const drawn = () => link()?.querySelector('svg[data-icon="activity"]')

  it('is there with its link, on a first visit too', async () => {
    m = await mount(<SidebarLinks />, { signIn: true, fixtures: { mode: 'accounts', data: uncommon } })
    await settle(() => !!link(), 'the link')
    expect(drawn()).not.toBeNull()
    // What is drawn from then on needs no other file.
    expect(localStorage.getItem('pb.linkIcons')).toContain('activity')
  })

  it('is drawn from what the device keeps, at once', async () => {
    localStorage.setItem('pb.linkIcons', JSON.stringify({ 'alarm-clock-off': [['path', { d: 'M1 1h2' }]] }))
    m = await mount(<LinkIcon link={{ kind: 'own', icon: 'alarm-clock-off' }} />, { fixtures: { mode: 'accounts' } })
    expect(document.querySelector('svg path[d="M1 1h2"]')).not.toBeNull()
  })
})

describe('after an administrator saves', () => {
  it('their menus have the new list before they are opened again', async () => {
    let save: ReturnType<typeof useChangeLinks> | undefined
    let listed = false
    const Editor = () => {
      save = useChangeLinks()
      listed = useSiteLinkList().data !== undefined
      return <SidebarLinks />
    }
    const Page = ({ show }: { show: ReactNode }) => <>{show}</>
    const fixtures = { mode: 'accounts' as const, data: scene }
    m = await mount(<Page show={<Editor />} />, { signIn: true, fixtures })
    await settle(() => listed && !!link(), 'the list')
    await act(async () => void (await save!.mutateAsync((links) => links.filter((l) => l.id !== NAME))))
    await settle(() => !m!.qc.isFetching(), 'read again')
    const read = m!.qc.getQueriesData<{ links: { id: string }[] }>({ queryKey: featuresKey }).flatMap((q) => q[1] ?? [])
    expect(read.flatMap((d) => d.links.map((l) => l.id))).not.toContain(NAME)
    await settle(() => lastHelp()?.links.every((l) => l.id !== NAME) === true, 'the sign-in page`s')
  })
})

// What stands above the help of "Me", and under the links of About, keeps its room while it is read again.
describe('what would push the links', () => {
  const rows = () => {
    const title = [...document.querySelectorAll('[data-slot="me-page"] h2')].find(
      (h) => h.textContent === t.spaces.section,
    )
    return title?.parentElement?.querySelector(':scope > div')?.children.length ?? 0
  }
  const page = (
    <SidebarProvider>
      <MePage />
    </SidebarProvider>
  )

  it('"Me" keeps the room of as many spaces as it drew last, and keeps nothing else of them', async () => {
    wide = narrow()
    const fixtures = { mode: 'accounts' as const, data: scene }
    m = await mount(page, { signIn: true, fixtures })
    await settle(() => localStorage.getItem('pb.spaceRows') !== null, 'remembered')
    await settle(() => !m!.qc.isFetching(), 'the answers')
    const drawnBefore = rows()
    const kept = localStorage.getItem('pb.spaceRows')!
    for (const space of m.fx.data.spaces) {
      expect(kept).not.toContain(space.info.name)
      expect(kept).not.toContain(space.info.id)
    }
    expect(staysHere('pb.spaceRows', kept)).toBe(false)
    const imports = () => document.querySelector('[data-slot="me-page"]')!.textContent!.includes(onButton(t.nav.import))
    expect(imports()).toBe(true)
    await m.unmount()
    // A page opened anew: which space the tab was in is not known.
    sessionStorage.clear()
    const h = held()
    m = await mount(page, {
      signIn: true,
      fixtures,
      delay: (_method, url) => (url.startsWith('/api/spaces') ? h.gate : 0),
    })
    await person()
    expect(imports()).toBe(true)
    expect(drawnBefore).toBeGreaterThan(1)
    expect(rows()).toBe(drawnBefore)
    await act(async () => h.release())
    await settle(() => !m!.qc.isFetching(), 'the spaces')
    await drawn()
    expect(rows()).toBe(drawnBefore)
  })

  it('"Me" keeps the room of a few spaces on a first visit', async () => {
    wide = narrow()
    const h = held()
    m = await mount(page, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      delay: (_method, url) => (url.startsWith('/api/spaces') ? h.gate : 0),
    })
    await person()
    expect(rows()).toBe(3)
    h.release()
  })

  it('About keeps the row of the server`s version for whoever saw it last', async () => {
    const fixtures = { mode: 'accounts' as const }
    const row = () => document.querySelector('[data-about="server"]')
    m = await mount(<AboutPanel />, { signIn: true, fixtures })
    await settle(() => !!row() && !m!.qc.isFetching(), 'the version')
    await m.unmount()
    const h = held()
    m = await mount(<AboutPanel />, {
      signIn: true,
      fixtures,
      delay: (_method, url) => (url.startsWith('/api/meta') ? h.gate : 0),
    })
    await person()
    const before = row()
    expect(before).not.toBeNull()
    await act(async () => h.release())
    await settle(() => !m!.qc.isFetching(), 'the version')
    await drawn()
    expect(row()).toBe(before)
  })
})
