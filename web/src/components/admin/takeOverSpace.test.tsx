// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ta } from '@/i18n/admin'
import { addPerson, addSpace, addTenant, tenancyOn } from '@/testing/adminScene'
import {
  byLabel,
  click,
  installDomShims,
  menuOf,
  mount,
  pickFromMenu,
  settle,
  type,
  type FxMounted,
  type MountOptions,
} from '@/testing/harness'
import { adminPath } from '@/lib/urls'
import { AdminGate } from './AdminGate'

// "Take over…" on a space of the administration: offered where the server allows it, asks for a reason, says why it
// was refused.

beforeAll(() => installDomShims())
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

let theirs = ''
async function open(scene?: (d: FixtureData) => void, entries: MountOptions['entries'] = ['/admin/spaces']) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        const other = addPerson(d, 'other')
        theirs = addSpace(d, '手册', { owner: other }).info.id
        addSpace(d, '我的手记', { owner: other, personal: true })
        addSpace(d, '自己的', { owner: d.auth.users[0] })
        scene?.(d)
      },
    },
    entries,
  })
  await settle(() => document.querySelector('tbody tr[data-space]') !== null, 'the spaces', 1000)
}
const row = (name: string) => byLabel(ta.spaces.moreFor(name))!.closest('tr')
const offered = async (name: string) => (await menuOf(row(name))).includes(ta.spaces.takeover)
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const submit = () =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === ta.spaces.takeoverConfirm)!
const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/takeover'))
async function openDialog() {
  await pickFromMenu(row('手册'), ta.spaces.takeover)
  await settle(() => dialog() !== null, 'the dialog')
}

describe('Take over a space', () => {
  it('is offered for another person’s space, not for a personal space or one’s own', async () => {
    await open()
    expect(await offered('手册')).toBe(true)
    expect(await offered('我的手记')).toBe(false)
    expect(await offered('自己的')).toBe(false)
  })

  it('is not offered without the permission', async () => {
    await open((d) => {
      const me = d.auth.users[0]
      me.permissions = (me.permissions ?? []).filter((k) => k !== 'tenant.spaces.takeover')
    })
    expect(await offered('手册')).toBe(false)
  })

  it('is not offered inside the scope of an organization one is no member of', async () => {
    let acme = ''
    await open(
      (d) => {
        tenancyOn(d)
        acme = addTenant(d, 'acme', 'Acme').id
        for (const s of d.spaces) d.admin.spaceExtra[s.info.id] = { ...d.admin.spaceExtra[s.info.id], tenant: acme }
      },
      (fx) => [adminPath('spaces', undefined, fx.data.admin.tenants.find((x) => x.slug === 'acme')!.id)],
    )
    expect(acme).not.toBe('')
    expect(await offered('手册')).toBe(false)
  })

  it('needs a reason, sends it, says what was done and reads the list again', async () => {
    await open()
    await openDialog()
    expect(dialog()!.textContent).toContain(ta.spaces.takeoverHelp)
    expect(submit().disabled).toBe(true)
    await type(dialog()!.querySelector('input')!, '   ')
    expect(submit().disabled).toBe(true)
    await type(dialog()!.querySelector('input')!, ' 所有者已离职 ')
    const reads = () => m!.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/admin/spaces')).length
    const before = reads()
    await click(submit())
    await settle(() => dialog() === null, 'the dialog closing')
    expect(posts().map((r) => [r.url, JSON.parse(r.body!)])).toEqual([
      [`/api/admin/spaces/${theirs}/takeover`, { reason: '所有者已离职' }],
    ])
    await settle(() => document.body.textContent!.includes(ta.spaces.takenOver('手册')), 'the toast')
    await settle(() => reads() > before, 'the list again')
  })

  it('stays open and says why the server refused', async () => {
    await open()
    m!.fx.fail('POST', '/api/admin/spaces/:id/takeover', 409, { code: 'viewer_cannot_own' })
    await openDialog()
    await type(dialog()!.querySelector('input')!, '原因')
    await click(submit())
    await settle(() => dialog()?.textContent?.includes(ta.spaces.errors.viewerTakeover) === true, 'the refusal')
  })
})
