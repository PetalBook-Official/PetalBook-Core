// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { githubProvider } from '@/api/fixtures/data/connections'
import { rememberSpace } from '@/api/hooks'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from '@/components/admin/AdminGate'
import { TenantSignin } from '@/components/admin/OrgDomains'
import { NewSpaceDialog } from '@/components/layout/NewSpaceDialog'
import { HomeWaiting } from '@/components/layout/RouteWaiting'
import { UserMenu } from '@/components/layout/UserMenu'
import { PageReminder } from '@/components/todos/PageReminder'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tfb } from '@/i18n/feedback'
import { tg } from '@/i18n/github'
import { ttd } from '@/i18n/todos'
import MePage from '@/pages/MePage'
import { setWidth } from '@/testing/phoneApp'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, locationText, mount, settle, type FxMounted, openSubmenu } from '@/testing/harness'

// Places whose parts depend on a switch, a role or an ability: nothing is there and then gone while the answer is out,
// what was there the last time is there at once, and an address waits for the server (lib/known).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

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
    vi.unstubAllGlobals()
  }
}
const text = () => document.body.textContent ?? ''
const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent?.trim())
const asked = (what: string) => settle(() => m!.requests.some((r) => r.url.startsWith(what)), `${what} asked`)

// Time for what an answer changes to be drawn.
const rest = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))))

function held() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}

describe('on a phone', () => {
  it('home has no button of the drawer while it is waited for: the page has none', async () => {
    wide = narrow()
    m = await mount(
      <SidebarProvider>
        <HomeWaiting />
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => document.querySelector('header') !== null, 'the bar')
    expect(document.querySelector('[data-slot="sidebar-trigger"]')).toBeNull()
  })

  it('"Me" has its rows of last time at once', async () => {
    wide = narrow()
    const page = (
      <SidebarProvider>
        <MePage />
      </SidebarProvider>
    )
    const scene = { mode: 'accounts' as const, data: (d: FixtureData) => void (d.features['features.feedback'] = true) }
    m = await mount(page, { signIn: true, fixtures: scene })
    await settle(() => text().includes(tfb.menu.replace(/…$/, '')), 'the row')
    const importing = () => document.querySelector('a[href$="/import"]')
    await settle(() => importing() !== null, 'the import')
    const space = m.fx.data.spaces[0]!.info.id
    await m.unmount()
    rememberSpace(space)
    m = await mount(page, {
      signIn: true,
      fixtures: scene,
      delay: (_method, url) => (/^\/api\/(settings|spaces$)/.test(url) ? Infinity : 0),
    })
    await asked('/api/settings')
    expect(importing()).not.toBeNull()
    expect(text()).toContain(tfb.menu.replace(/…$/, ''))
  })
})

describe('the user menu', () => {
  it('gets nothing new while it is open', async () => {
    const h = held()
    m = await mount(
      <SidebarProvider>
        <UserMenu />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts', data: (d) => void (d.features['features.feedback'] = true) },
        delay: (_method, url) => (url.startsWith('/api/settings') ? h.gate : 0),
      },
    )
    const trigger = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!
    await settle(() => trigger() !== null, 'the button')
    // The feedback is in the menu's help.
    const openHelp = async () => {
      await click(trigger())
      await settle(() => items().length > 0, 'the menu')
      const n = items().length
      await openSubmenu(document.querySelector('[data-slot="dropdown-menu-sub-trigger"]'))
      await settle(() => items().length > n, 'the help')
    }
    await openHelp()
    expect(items()).not.toContain(tfb.menu)
    await act(async () => h.release())
    await settle(
      () => m!.qc.getQueriesData({ queryKey: ['settings', 'features'] }).some(([, data]) => data !== undefined),
      'the answer',
    )
    await rest()
    expect(items()).not.toContain(tfb.menu)
    await click(trigger())
    await settle(() => items().length === 0, 'it to close')
    await openHelp()
    expect(items()).toContain(tfb.menu)
  })

  it('has the items of last time the first time it is opened, before the server has said anything', async () => {
    const menu = (
      <SidebarProvider>
        <UserMenu />
      </SidebarProvider>
    )
    const scene = { mode: 'accounts' as const, data: (d: FixtureData) => void (d.features['features.feedback'] = true) }
    const trigger = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!
    m = await mount(menu, { signIn: true, fixtures: scene })
    await settle(
      () => m!.qc.getQueriesData({ queryKey: ['settings', 'features'] }).some(([, data]) => data !== undefined),
      'the answer',
    )
    await rest()
    await m.unmount()
    m = await mount(menu, {
      signIn: true,
      fixtures: scene,
      delay: (_method, url) => (url.startsWith('/api/settings') ? Infinity : 0),
    })
    await settle(() => trigger() !== null, 'the button')
    await click(trigger())
    await settle(() => items().length > 0, 'the menu')
    expect(items()).toContain(tfb.menu)
  })
})

describe('a new space', () => {
  it('offers no place before it is known which there are', async () => {
    const h = held()
    m = await mount(<NewSpaceDialog open onOpenChange={() => {}} onCreated={() => {}} />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void githubProvider(d, 'app') },
      delay: (_method, url) => (url.startsWith('/api/settings') ? h.gate : 0),
    })
    await asked('/api/account/links')
    await settle(() => document.querySelector('[role="dialog"] input') !== null, 'the dialog')
    await rest()
    expect(document.querySelectorAll('[name="new-space-where"]')).toHaveLength(0)
    expect(text()).not.toContain(tg.newSpace.noPlace)
    h.release()
  })
})

describe('the reminder of a page', () => {
  it('says nothing of e-mail before it is known whether there is any', async () => {
    const h = held()
    const page = '01HQ0000000000000000000000'
    m = await mount(
      <PageReminder
        page={page}
        typeName="note"
        values={{}}
        open
        onOpenChange={() => {}}
        anchor={() => document.body}
      />,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        delay: (_method, url) => (url.endsWith('/todo') ? h.gate : 0),
      },
    )
    await settle(() => document.querySelector('[data-slot="reminder-picker"]') !== null, 'the picker')
    expect(text()).not.toContain(ttd.picker.email)
    expect(document.querySelector('[data-slot="reminder-email-off"]')).toBeNull()
    h.release()
  })
})

describe('the administration', () => {
  let tenant = ''
  const scene = (more?: (d: FixtureData) => void) => ({
    mode: 'accounts' as const,
    empty: true,
    data: (d: FixtureData) => {
      tenancyOn(d)
      tenant = addTenant(d, 'acme', 'Acme').id
      more?.(d)
    },
  })

  it('the role of who joins by a domain waits for the domains', async () => {
    const h = held()
    function Signin() {
      return <TenantSignin tenant={tenant} />
    }
    m = await mount(<Signin />, {
      signIn: true,
      fixtures: scene(),
      delay: (_method, url) => (url.includes('/domains') ? h.gate : 0),
    })
    await settle(() => document.querySelector('[data-slot="tenant-signin"] section') !== null, 'the page')
    await rest()
    expect(document.querySelector('[data-setting-id$="domains.joinRole"], [data-slot="join-role"]')).toBeNull()
    h.release()
  })

  const console_ = (
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </SidebarProvider>
  )
  it('an address waits for the server, whatever was so the last time', async () => {
    const off = (d: FixtureData) => void (d.features['features.tenantAudit'] = false)
    m = await mount(console_, { signIn: true, fixtures: scene(off), entries: () => [`/admin/t/${tenant}`] })
    await settle(
      () => Object.keys(localStorage).some((k) => localStorage[k].includes('"features.tenantAudit":')),
      'it to be known',
    )
    const kept = Object.keys(localStorage).filter((k) => k.startsWith('pb.known.'))
    // As it would be had it been off.
    for (const k of kept)
      localStorage[k] = localStorage[k].replace('"features.tenantAudit":true', '"features.tenantAudit":false')
    await m.unmount()
    const h = held()
    m = await mount(console_, {
      signIn: true,
      fixtures: scene((d) => void (d.features['features.tenantAudit'] = true)),
      entries: () => [`/admin/t/${tenant}/audit`],
      delay: (_method, url) => (url.includes('/settings') ? h.gate : 0),
    })
    await asked('/api/admin/')
    await rest()
    expect(locationText()).toBe(`/admin/t/${tenant}/audit`)
    await act(async () => h.release())
    await settle(() => document.querySelector('a[href$="/audit"]') !== null, 'the section')
    expect(locationText()).toBe(`/admin/t/${tenant}/audit`)
  })
})
