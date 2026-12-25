// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { installDomShims, settle } from '@/testing/harness'
import type { FixtureData } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { addTenant } from '@/testing/adminScene'
import { bootApp } from '@/testing/shellApp'

beforeAll(installDomShims)
let app: Awaited<ReturnType<typeof bootApp>> | null = null
afterEach(async () => {
  await app?.stop()
  app = null
})

const q = (s: string) => document.querySelector<HTMLElement>(s)
const ready = () => settle(() => q('header[data-fold]') !== null && q('[data-slot="switcher"]') !== null, 'the page')
const added = () =>
  document.querySelectorAll(
    '[data-titlebar-row], [data-titlebar-menu], [data-slot="controls-room"], [data-slot="grab-room"], [data-slot="title-strip"], [data-slot="window-buttons"]',
  )
const open = async () => {
  if (!q('[data-slot="sidebar"][data-state="expanded"]'))
    await act(async () => q('button[data-slot="sidebar-trigger"]')!.click())
}
// The head's first line, in the order Tab reaches it.
const headLine = () => [...q('[data-slot="sidebar-head"]')!.querySelectorAll('button, a')]
// The window's buttons, in the top bar or in the sidebar's head.
const nameOf = (e: Element) =>
  e.hasAttribute('data-titlebar-menu')
    ? 'menu'
    : e.getAttribute('data-slot') === 'sidebar-trigger'
      ? 'toggle'
      : e.getAttribute('aria-label')
const group = (row: 'header[data-fold]' | '[data-slot="sidebar-head"]') =>
  [...document.querySelectorAll(`${row} [data-slot="window-buttons"] button`)].map(nameOf)
const close = async () => {
  if (q('[data-slot="sidebar"][data-state="expanded"]'))
    await act(async () => q('button[data-slot="sidebar-trigger"]')!.click())
}

// Goes to the print view of the space's first page.
async function openPrint() {
  // The bar is there before the space is (RouteWaiting).
  await settle(() => window.location.pathname.includes('/s/'), 'the space')
  const space = window.location.pathname.match(/\/s\/([^/]+)/)![1]
  const { spaceApi } = await import('@/api/client')
  const tree = await spaceApi(space).listPages()
  const router = window.history
  await act(async () => {
    router.pushState({}, '', `/s/${space}/p/${tree.items[0].id}/print`)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await settle(() => q('[data-slot="print-bar"]') !== null, 'the print view')
}

describe('the rows at the window’s top', () => {
  it('leave a browser as it was', async () => {
    app = await bootApp({})
    await ready()
    await open()
    expect(added()).toHaveLength(0)
    expect(q('[data-slot="sidebar-head"] [data-slot="switcher"]')).not.toBeNull()
    expect(document.documentElement.getAttributeNames().filter((n) => n.startsWith('data-titlebar'))).toEqual([])
  })

  it('keeps room after the bell only for controls at the right', async () => {
    app = await bootApp({ shell: { controls: 'right' } })
    await ready()
    const room = q('header[data-titlebar-row] > [data-slot="controls-room"]')!
    // Without a height the engine leaves it out of what overflows, and the bar would not fold for it.
    expect(room.className).toContain('self-stretch')
    // As wide as the controls, over the bar's padding: what comes under them by a pixel makes the bar fold.
    expect(room.className).toMatch(/(^| )-mr-3 w-\(--row-r\)( |$)/)
    await act(async () => app!.fake!.area('left'))
    expect(q('[data-slot="controls-room"]')).toBeNull()
  })

  it('keeps the switcher beside the toggle without controls at the left', async () => {
    app = await bootApp({ shell: { controls: 'right' } })
    await ready()
    await open()
    expect(q('[data-slot="sidebar-head"]')!.hasAttribute('data-titlebar-row')).toBe(true)
    expect(headLine().map((e) => e.getAttribute('data-slot') ?? '')).toContain('switcher')
  })

  it('gives the switcher a line of its own with controls at the left, after one group of buttons', async () => {
    app = await bootApp({ shell: { controls: 'left' } })
    await ready()
    await open()
    const line = headLine()
    expect(line.map(nameOf)).toEqual(['menu', 'toggle', t.nav.back, t.nav.forward])
    const switcher = q('[data-slot="switcher"]')!
    expect(q('[data-slot="sidebar-head"]')!.contains(switcher)).toBe(false)
    expect(line[3].compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  })
})

describe('the system’s window buttons in a tablet’s window', () => {
  const FULL = { top: 32, right: 0, bottom: 20, left: 0 }
  const WINDOW = { ...FULL, top: 53, controls: { top: 10, height: 43, left: 66, right: 0 } }
  const shell = {
    platform: 'ios' as const,
    controls: 'none' as const,
    calls: ['statusbar.share', 'nav.bar'],
    events: ['insets'],
    insets: WINDOW,
  }

  it('have the sidebar’s button after them and the switcher on the next line, and nothing of a title bar', async () => {
    app = await bootApp({ shell })
    await ready()
    await open()
    expect(headLine().map(nameOf)).toEqual(['toggle'])
    expect(q('[data-slot="sidebar-head"]')!.contains(q('[data-slot="switcher"]'))).toBe(false)
    expect(added()).toHaveLength(0)
    // In full screen the head is one line again, as in a browser.
    await act(async () => app!.fake!.emit('insets', FULL))
    expect(q('[data-slot="sidebar-head"] [data-slot="switcher"]')).not.toBeNull()
    expect(headLine().map(nameOf).at(-1)).toBe('toggle')
  })

  it('leave the head as it is while a banner has their row', async () => {
    app = await bootApp({ shell })
    await ready()
    await open()
    const { addTitleBanner } = await import('@/lib/titleBar')
    let off = () => {}
    await act(async () => void (off = addTitleBanner(document.createElement('div'))))
    expect(q('[data-slot="sidebar-head"] [data-slot="switcher"]')).not.toBeNull()
    await act(async () => off())
    expect(q('[data-slot="sidebar-head"] [data-slot="switcher"]')).toBeNull()
  })

  it('have a page named by the bar at the bottom keep its own bar beside them', async () => {
    app = await bootApp({ shell, phone: true, path: '/me' })
    await settle(() => q('[data-slot="me-page"]') !== null, 'the page')
    expect(q('header[data-fold]')).not.toBeNull()
    await act(async () => app!.fake!.emit('insets', FULL))
    expect(q('header[data-fold]')).toBeNull()
  })
})

describe('the window’s buttons', () => {
  const steps = () => [t.nav.back, t.nav.forward]

  it('are one group after controls at the left, in whichever row is there', async () => {
    app = await bootApp({ shell: { controls: 'left' } })
    await ready()
    await open()
    expect(group('[data-slot="sidebar-head"]')).toEqual(['menu', 'toggle', ...steps()])
    expect(group('header[data-fold]')).toEqual([])
    await close()
    expect(group('header[data-fold]')).toEqual(['menu', 'toggle', ...steps()])
    // First in the bar, before the page's own title.
    expect(q('header[data-fold]')!.firstElementChild!.getAttribute('data-slot')).toBe('window-buttons')
  })

  it('have no menu where the shell has none', async () => {
    app = await bootApp({ shell: { controls: 'left', calls: ['titlebar.set'] } })
    await ready()
    await open()
    expect(group('[data-slot="sidebar-head"]')).toEqual(['toggle', ...steps()])
  })

  it('start the top bar with Back and Forward while the sidebar’s head has the rest', async () => {
    app = await bootApp({ shell: { controls: 'right' } })
    await ready()
    await open()
    expect(group('header[data-fold]')).toEqual(steps())
    expect(group('[data-slot="sidebar-head"]')).toEqual([])
    await close()
    expect(group('header[data-fold]')).toEqual(['menu', 'toggle', ...steps()])
  })

  it('are in the top bar while the sidebar is a drawer', async () => {
    app = await bootApp({ shell: { controls: 'left' }, phone: true })
    await settle(() => q('header[data-fold]') !== null, 'the page')
    expect(group('header[data-fold]')).toEqual(['menu', 'toggle', ...steps()])
  })

  it('leave the sidebar’s head on one line under a banner, which the controls are over', async () => {
    app = await bootApp({
      shell: { controls: 'left' },
      data: (d) => void (d.auth.scoped = addTenant(d, 'acme', 'Acme').id),
    })
    await ready()
    await settle(() => q('[data-slot="scoped-banner"]') !== null, 'the banner')
    await open()
    expect(headLine().map((e) => e.getAttribute('data-slot'))).toContain('switcher')
    expect(group('header[data-fold]')).toEqual(steps())
    // As tall as the top bar beside it, so that the buttons of both stand level.
    expect(q('[data-slot="sidebar-head"]')!.className).toMatch(/(^| )h-\(--topbar-row\)( |$)/)
    expect(q('[data-slot="sidebar-head"]')!.hasAttribute('data-titlebar-row')).toBe(false)
  })

  it('are not in a browser, nor in a shell whose window has a title bar', async () => {
    app = await bootApp({ shell: { calls: ['menu.popup', 'theme.set'] } })
    await ready()
    await close()
    expect(q('[data-slot="window-buttons"]')).toBeNull()
    expect(q('header[data-fold]')!.firstElementChild!.getAttribute('data-slot')).toBe('sidebar-trigger')
  })
})

describe('the room to grab the window by', () => {
  it('is in the top bar, and goes last where the bar has no more to fold', async () => {
    app = await bootApp({ shell: { controls: 'right' } })
    await ready()
    const room = q('header[data-titlebar-row] > [data-slot="grab-room"]')!
    // It does not shrink, so the bar folds for it, up to the last step.
    expect(room.className).toMatch(/\bshrink-0\b/)
    expect(room.className).toMatch(/\bfold-4:shrink\b/)
    // The title gives way after it, by this name (titlebar.css).
    expect(room.previousElementSibling!.getAttribute('data-slot')).toBe('bar-title')
  })

  it('is not there in a browser', async () => {
    app = await bootApp({})
    await ready()
    expect(q('[data-slot="grab-room"]')).toBeNull()
  })
})

describe('a banner above the app', () => {
  const scoped = (d: FixtureData) => void (d.auth.scoped = addTenant(d, 'acme', 'Acme').id)

  it('is the window’s row: the menu is in it, and the bar under it needs no room to grab', async () => {
    app = await bootApp({ shell: {}, data: scoped })
    await ready()
    await settle(() => q('[data-slot="scoped-banner"]') !== null, 'the banner')
    expect(document.documentElement.hasAttribute('data-titlebar-covered')).toBe(true)
    expect(document.querySelectorAll('[data-titlebar-menu]')).toHaveLength(1)
    expect(q('[data-slot="scoped-banner"] [data-titlebar-menu]')).not.toBeNull()
    expect(q('[data-slot="grab-room"]')).toBeNull()
  })

  it('has the only menu over the print view too', async () => {
    app = await bootApp({ shell: {}, data: scoped })
    await ready()
    await openPrint()
    expect(document.querySelectorAll('[data-titlebar-menu]')).toHaveLength(1)
    expect(q('[data-slot="scoped-banner"] [data-titlebar-menu]')).not.toBeNull()
  })

  it('has no menu in a browser', async () => {
    app = await bootApp({ data: scoped })
    await ready()
    await settle(() => q('[data-slot="scoped-banner"]') !== null, 'the banner')
    expect(added()).toHaveLength(0)
  })
})

describe('the administration', () => {
  const frame = () => settle(() => q('[data-slot="admin-layout"]') !== null, 'the console')
  const menus = () => document.querySelectorAll('[data-titlebar-menu]')

  const buttons = (within: string) =>
    [...document.querySelectorAll(`${within} [data-slot="window-buttons"] button`)].map(nameOf)
  const steps = () => [t.nav.back, t.nav.forward]
  const fold = async (label: string) => {
    await act(async () => q(`aside button[aria-label="${label}"]`)!.click())
  }

  it('has its sidebar’s head and its trail as the row, with controls at the right', async () => {
    app = await bootApp({ shell: { controls: 'right' }, path: '/admin/users' })
    await frame()
    if (q('aside[data-collapsed]')) await fold(tc.expand)
    expect(q('[data-slot="admin-brand"]')!.hasAttribute('data-titlebar-row')).toBe(true)
    expect(q('[data-slot="admin-topbar"]')!.hasAttribute('data-titlebar-row')).toBe(true)
    await settle(() => !document.documentElement.hasAttribute('data-titlebar-bare'), 'a row of its own')
    expect(menus()).toHaveLength(1)
    expect(q('[data-slot="admin-brand"] [data-titlebar-menu]')).not.toBeNull()
    expect(buttons('[data-slot="admin-topbar"]')).toEqual(steps())
    await fold(tc.collapse)
    expect(menus()).toHaveLength(1)
    expect(buttons('[data-slot="admin-topbar"]')).toEqual(['menu', ...steps()])
  })

  it('keeps the buttons at one place after controls at the left, as its sidebar folds', async () => {
    app = await bootApp({ shell: { controls: 'left' }, path: '/admin/users' })
    await frame()
    if (q('aside[data-collapsed]')) await fold(tc.expand)
    const lead = q('[data-slot="admin-lead"]')!
    expect(buttons('[data-slot="admin-lead"]')).toEqual(['menu', ...steps()])
    expect(document.querySelectorAll('[data-slot="window-buttons"]')).toHaveLength(2) // the hidden phone bar's
    await fold(tc.collapse)
    expect(q('[data-slot="admin-lead"]')).toBe(lead)
    expect(menus()).toHaveLength(1)
  })

  it('has its own header as the row on a narrow window, with one hamburger', async () => {
    app = await bootApp({ shell: {}, path: '/admin/users', phone: true })
    await frame()
    await settle(() => q('[data-slot="admin-layout"] header[data-titlebar-row]') !== null, 'the row')
    const row = q('[data-slot="admin-layout"] header[data-titlebar-row]')!
    expect(menus()).toHaveLength(1)
    expect(row.contains(menus()[0])).toBe(true)
    expect(row.querySelectorAll('svg.lucide-menu')).toHaveLength(1)
    expect(buttons('header[data-titlebar-row]')).toEqual(['menu', tc.menu, ...steps()])
    expect(document.documentElement.hasAttribute('data-titlebar-bare')).toBe(false)
  })

  it.each([false, true])('keeps the header as the row in an organization’s scope (phone: %s)', async (phone) => {
    app = await bootApp({
      shell: {},
      path: '/admin/t/01TNACMEXX/users',
      phone,
      data: (d) => void addTenant(d, 'acme', 'Acme'),
    })
    await frame()
    await settle(() => q('[data-slot="scope-banner"]') !== null, 'the bar')
    // The bar stands under the header, so it is never the window's top row.
    expect(q('[data-slot="scope-banner"]')!.hasAttribute('data-titlebar-row')).toBe(false)
    const row = phone ? '[data-slot="admin-layout"] header[data-titlebar-row]' : '[data-slot="admin-topbar"]'
    await settle(() => q(row)?.hasAttribute('data-titlebar-row') === true, 'the row')
    expect(menus()).toHaveLength(1)
  })

  it('is as it was in a browser', async () => {
    app = await bootApp({
      path: '/admin/t/01TNACMEXX/users',
      phone: true,
      data: (d) => void addTenant(d, 'acme', 'Acme'),
    })
    await frame()
    await settle(() => q('[data-slot="scope-banner"]') !== null, 'the bar')
    expect(added()).toHaveLength(0)
    expect(document.querySelectorAll('[data-slot="admin-layout"] header svg.lucide-panel-left')).toHaveLength(1)
  })
})

describe('a document in a narrow window without a title bar', () => {
  it('has one Back, the group’s own, and keeps the sidebar’s button', async () => {
    app = await bootApp({ shell: { controls: 'right' }, phone: true })
    await settle(() => q('header[data-fold]') !== null, 'the bar')
    const { spaceApi } = await import('@/api/client')
    await settle(() => window.location.pathname.includes('/s/'), 'the space')
    const space = window.location.pathname.match(/\/s\/([^/]+)/)![1]
    const id = (await spaceApi(space).listPages()).items[0].id
    await act(async () => {
      window.history.pushState({}, '', `/s/${space}/p/${id}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => q('.pb-title') !== null, 'the document')
    expect(document.querySelectorAll('[data-slot="bar-back"]')).toHaveLength(0)
    expect(group('header[data-fold]')).toContain('toggle')
    expect(group('header[data-fold]').filter((n) => n === t.nav.back)).toHaveLength(1)
  })
})

describe('the print bar and the bar’s loading shape', () => {
  async function draw(node: ReactNode, shell: boolean) {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
    const { installFakeShell } = await import('@/testing/fakeShell')
    const fake = shell ? installFakeShell({}) : null
    const { installTitleBar } = await import('@/lib/titleBar')
    const uninstall = installTitleBar()
    const { TopBarSkeleton } = await import('@/components/skeletons')
    const { SidebarProvider } = await import('@/components/ui/sidebar')
    // The router of the same load of the modules as the bar.
    const { MemoryRouter } = await import('react-router')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarProvider open={false}>
            <TopBarSkeleton />
            {node}
          </SidebarProvider>
        </MemoryRouter>,
      ),
    )
    return async () => {
      await act(async () => root.unmount())
      uninstall()
      fake?.remove()
      host.remove()
      vi.restoreAllMocks()
      vi.resetModules()
    }
  }

  it('are rows in a shell and plain in a browser', async () => {
    let stop = await draw(null, false)
    expect(q('[data-skeleton="topbar"]')!.childElementCount).toBe(0)
    expect(q('[data-skeleton="topbar"]')!.getAttribute('aria-hidden')).toBe('true')
    await stop()
    stop = await draw(null, true)
    expect(q('[data-skeleton="topbar"][data-titlebar-row] [data-titlebar-menu]')).not.toBeNull()
    await stop()
  })

  it('the print view’s bar holds the menu, and is a row', async () => {
    app = await bootApp({ shell: {} })
    await ready()
    await openPrint()
    expect(q('[data-slot="print-bar"]')!.hasAttribute('data-titlebar-row')).toBe(true)
    const menu = q('[data-slot="print-bar"] [data-titlebar-menu]')!
    // In the window's corner, not in the paper's column.
    expect(menu.parentElement).toBe(q('[data-slot="print-bar"]'))
  })
})
