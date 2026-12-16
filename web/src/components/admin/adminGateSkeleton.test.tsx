// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { ADMIN_MAIN, ADMIN_MAX, ADMIN_MAX_WIDE } from '@/components/layout/frames'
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
    list: document.querySelector('[data-skeleton="list"]'),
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
  it('the users are a strip of tabs and a table, in the wide frame', async () => {
    const s = await open('/admin/users')
    expect(s.tabs).not.toBeNull()
    expect(s.list).not.toBeNull()
    expect(s.cards).toBeNull()
    expect(s.actions).not.toBeNull()
    expect(s.back).toBeNull()
    for (const c of `${ADMIN_MAIN} ${ADMIN_MAX_WIDE}`.split(' ')) expect(tokens(s.main)).toContain(c)
  })
  it('a tenant of the list is tabs and cards, in the readable frame', async () => {
    const s = await open('/admin/tenants/01TNACMEXX')
    expect(s.tabs).not.toBeNull()
    expect(s.cards).not.toBeNull()
    expect(s.back).not.toBeNull()
    for (const c of `${ADMIN_MAIN} ${ADMIN_MAX}`.split(' ')) expect(tokens(s.main)).toContain(c)
    expect(tokens(s.main)).not.toContain(ADMIN_MAX_WIDE)
  })
  it('a section of one narrow page has no tabs and the readable width', async () => {
    const s = await open('/admin/mail')
    expect(s.tabs).toBeNull()
    expect(tokens(s.main)).toContain(ADMIN_MAX)
  })
})
