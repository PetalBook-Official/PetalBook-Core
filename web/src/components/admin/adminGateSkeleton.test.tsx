// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { ADMIN_MAIN, ADMIN_MAX } from '@/components/layout/frames'
import { SidebarProvider } from '@/components/ui/sidebar'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'

// The console's chunk never arrives here: what stands in its place is the shape of the page asked for.
vi.mock('./AdminRoute', () => new Promise(() => {}))

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const open = async (path: string) => {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    { signIn: true, fixtures: { mode: 'accounts' }, entries: [path] },
  )
  await settle(() => document.querySelector('[data-skeleton="admin-frame"]') !== null, 'the frame')
  const main = document.querySelector('[data-skeleton="admin-main"]')!
  return {
    main,
    tabs: document.querySelector('[data-skeleton="tabs"]'),
    cards: document.querySelector('[data-skeleton="cards"]'),
    list: document.querySelector('[data-skeleton="table"]'),
    back: document.querySelector('[data-skeleton="back"]'),
    actions: document.querySelector('[data-skeleton="actions"]'),
  }
}
const tokens = (e: Element) => (e.getAttribute('class') ?? '').split(/\s+/)

describe('the console before its chunk is there', () => {
  it('the overview is cards, with no tabs', async () => {
    const s = await open('/admin')
    expect(s.cards).not.toBeNull()
    expect(s.tabs).toBeNull()
    expect(s.list).toBeNull()
  })
  it('the users are a strip of tabs and a table, in the console frame', async () => {
    const s = await open('/admin/users')
    expect(s.tabs).not.toBeNull()
    expect(s.list).not.toBeNull()
    expect(s.cards).toBeNull()
    expect(s.actions).not.toBeNull()
    expect(s.back).toBeNull()
    for (const c of `${ADMIN_MAIN} ${ADMIN_MAX}`.split(' ')) expect(tokens(s.main)).toContain(c)
  })
  it('a tenant of the list is tabs and cards, in the same frame, its content at the readable width', async () => {
    const s = await open('/admin/tenants/01TNACMEXX')
    expect(s.tabs).not.toBeNull()
    expect(s.cards).not.toBeNull()
    expect(s.back).not.toBeNull()
    for (const c of `${ADMIN_MAIN} ${ADMIN_MAX}`.split(' ')) expect(tokens(s.main)).toContain(c)
  })
  it('a section of one narrow page has no tabs and the same frame', async () => {
    // (Push notifications is one page; the others of its kind have their settings beside them.)
    const s = await open('/admin/push')
    expect(s.tabs).toBeNull()
    expect(tokens(s.main)).toContain(ADMIN_MAX)
  })
})

describe('the console whose code was read ahead', () => {
  it('is drawn at once, with no placeholder', async () => {
    const preload = await import('@/lib/preload')
    vi.spyOn(preload.chunks, 'admin').mockResolvedValue({ default: () => <p data-slot="read-ahead">ready</p> })
    preload.preloadAdmin()
    await vi.waitFor(() => expect(preload.AdminRoute.ready()).not.toBeNull())
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/admin/*" element={<AdminGate />} />
        </Routes>
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/admin/users'] },
    )
    await settle(() => document.querySelector('[data-slot="read-ahead"]') !== null, 'the console')
    expect(document.querySelector('[data-skeleton="admin-frame"]')).toBeNull()
  })
})
