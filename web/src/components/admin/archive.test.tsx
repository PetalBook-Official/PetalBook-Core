// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { sharedSpace } from '@/api/fixtures/data/model'
import { apiErrorText } from '@/i18n/apiErrors'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ta } from '@/i18n/admin'
import { ts } from '@/i18n/storage'
import { absoluteTime } from '@/lib/time'
import { byLabel, click, installDomShims, mount, press, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'

// Archiving from the administration's list of spaces (docs/api.md, "Archive"): what an archived and a restoring space
// show, the confirmation, the refusals in plain words, keeping a space from being archived, and restoring.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const rows = () => [...document.querySelectorAll<HTMLElement>('tbody tr[data-space]')]
const rowOf = (name: string) => rows().find((r) => r.querySelector('th')?.textContent?.includes(name))!
const cacheOf = (name: string) => rowOf(name).querySelector('[data-slot="space-cache"]')!.textContent ?? ''
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].findLast((e) => e.textContent?.trim() === label)!
const dialog = () => document.querySelector('[role="alertdialog"]')
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined

async function openMenu(name: string) {
  const trigger = byLabel(ta.spaces.moreFor(name)) as HTMLElement
  const open = () =>
    trigger.getAttribute('aria-expanded') === 'true' && document.querySelectorAll('[role="menuitem"]').length > 0
  const until = Date.now() + 5_000
  while (Date.now() < until) {
    if (open()) return
    if (trigger.getAttribute('aria-expanded') !== 'true') await click(trigger)
    const retry = Date.now() + 1_000
    while (!open() && Date.now() < retry) await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
  }
  if (!open()) throw new Error('never happened: the actions')
}

const open = () =>
  mount(routes, {
    entries: ['/admin/spaces'],
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void sharedSpace(d, 'owner', '团队空间') },
  })
const idOf = (name: string) => m!.fx.data.spaces.find((s) => s.info.name === name)!.info.id
// The space follows a remote (its sync state says so), so it may be archived.
const connect = (name: string) => {
  m!.fx.data.spaces.find((s) => s.info.name === name)!.info.sync = 'ok'
}
const reload = () => m!.qc.invalidateQueries({ queryKey: ['admin', 'spaces'] })

describe('archiving a space from the list', () => {
  it('shows an archived space with when, and a restoring one with the seconds left', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    const id = idOf('团队空间')
    m.fx.data.admin.spaceExtra[id] = { storage: { cache: 'archived', archivedAt: '2026-10-02T08:00:00Z' } as never }
    await reload()
    await settle(() => cacheOf('团队空间').includes(ts.spaces.caches.archived), 'an archived space')
    expect(cacheOf('团队空间')).toContain(ts.spaces.archivedAt(absoluteTime('2026-10-02T08:00:00Z')))
    m.fx.data.admin.spaceExtra[id] = {
      storage: {
        cache: 'restoring',
        archivedAt: '2026-10-02T08:00:00Z',
        restore: { phase: 'fetching', eta: 41 },
      } as never,
    }
    m.fx.data.admin.restores[id] = { since: Date.now(), eta: 41 }
    await reload()
    await settle(() => cacheOf('团队空间').includes(ts.spaces.caches.restoring), 'a restoring space')
    expect(cacheOf('团队空间')).toContain(ts.spaces.restoreEta(41))
  })

  it('says what archiving does, and archives a space that follows a remote', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    connect('团队空间')
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.archive))
    await settle(() => dialog() !== null, 'the confirmation')
    expect(dialog()!.textContent).toContain(ts.spaces.archiveTitle('团队空间'))
    expect(dialog()!.textContent).toContain(ts.spaces.archiveHelp)
    // Asking does nothing yet.
    expect(m.requests.some((r) => r.method === 'POST' && r.url.endsWith('/archive'))).toBe(false)
    await click(buttonIn(dialog(), ts.spaces.archiveConfirm))
    await settle(() => cacheOf('团队空间').includes(ts.spaces.caches.archived), 'the archived space')
    expect(
      m.requests.some((r) => r.method === 'POST' && r.url === `/api/admin/spaces/${idOf('团队空间')}/archive`),
    ).toBe(true)
  })

  it('says why a space is not archived: no remote, or what keeps it', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    // A space with no remote is the only copy of its pages.
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.archive))
    await settle(() => dialog() !== null, 'the confirmation')
    await click(buttonIn(dialog(), ts.spaces.archiveConfirm))
    await settle(() => dialog()!.textContent!.includes(apiErrorText('archive_needs_remote', {}, '') ?? ''), 'no remote')
    await click(buttonIn(dialog(), ta.spaces.cancel))
    await settle(() => dialog() === null, 'closed')
    // A busy space says the reason the server gave.
    connect('团队空间')
    m.fx.fail('POST', '/api/admin/spaces/:id/archive', 409, { code: 'busy', message: 'x', reason: 'it has drafts' })
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.archive))
    await settle(() => dialog() !== null, 'the confirmation again')
    await click(buttonIn(dialog(), ts.spaces.archiveConfirm))
    await settle(() => dialog()!.textContent!.includes('it has drafts'), 'the reason')
    expect(dialog()!.textContent).toContain(ts.spaces.errors.archiveBusy)
  })

  it('keeps a space from archiving and lets it go again', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.keep))
    await settle(() => cacheOf('团队空间').includes(ts.spaces.kept), 'kept')
    const put = m.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/storage'))
    expect(JSON.parse(put!.body!)).toEqual({ keep: true })
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.unkeep))
    await settle(() => !cacheOf('团队空间').includes(ts.spaces.kept), 'allowed again')
  })

  it('restores an archived space from its menu, and not one that is there', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    await openMenu('团队空间')
    expect(menuItem(ts.spaces.restore).getAttribute('aria-disabled')).toBe('true')
    await press(document.activeElement ?? document, 'Escape')
    await settle(() => document.querySelectorAll('[role="menuitem"]').length === 0, 'the menu closed')
    m.fx.data.admin.spaceExtra[idOf('团队空间')] = { storage: { cache: 'archived' } as never }
    await reload()
    await settle(() => cacheOf('团队空间').includes(ts.spaces.caches.archived), 'an archived space')
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.restore))
    await settle(() => cacheOf('团队空间').includes(ts.spaces.caches.restoring), 'restoring')
    expect(m.requests.some((r) => r.method === 'POST' && r.url.endsWith('/restore'))).toBe(true)
  })
})
