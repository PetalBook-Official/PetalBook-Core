// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { installDomShims, settle } from '@/testing/harness'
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
    '[data-titlebar-row], [data-titlebar-menu], [data-slot="controls-room"], [data-slot="title-strip"]',
  )
const open = async () => {
  if (!q('[data-slot="sidebar"][data-state="expanded"]'))
    await act(async () => q('button[data-slot="sidebar-trigger"]')!.click())
}
// The head's first line, in the order Tab reaches it.
const headLine = () => [...q('[data-slot="sidebar-head"]')!.querySelectorAll('button, a')]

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

  it('gives the switcher a line of its own with controls at the left, after the menu and the toggle', async () => {
    app = await bootApp({ shell: { controls: 'left' } })
    await ready()
    await open()
    const line = headLine()
    expect(line.map((e) => (e.hasAttribute('data-titlebar-menu') ? 'menu' : e.getAttribute('data-slot')))).toEqual([
      'menu',
      'sidebar-trigger',
    ])
    const switcher = q('[data-slot="switcher"]')!
    expect(q('[data-slot="sidebar-head"]')!.contains(switcher)).toBe(false)
    expect(line[1].compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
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
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <SidebarProvider open={false}>
          <TopBarSkeleton />
          {node}
        </SidebarProvider>,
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
    const space = window.location.pathname.match(/\/s\/([^/]+)/)![1]
    const { spaceApi } = await import('@/api/client')
    const tree = await spaceApi(space).listPages()
    const router = window.history
    await act(async () => {
      router.pushState({}, '', `/s/${space}/p/${tree.items[0].id}/print`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => q('[data-slot="print-bar"]') !== null, 'the print view')
    expect(q('[data-slot="print-bar"]')!.hasAttribute('data-titlebar-row')).toBe(true)
    expect(q('[data-slot="print-bar"] [data-titlebar-menu]')).not.toBeNull()
  })
})
