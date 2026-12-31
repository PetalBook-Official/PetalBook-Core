// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { pollMs } from '@/api/manage'
import type { SpaceMovePlan } from '@/api/types'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ta } from '@/i18n/admin'
import { tg } from '@/i18n/manage'
import { tr } from '@/i18n/roles'
import { tmv } from '@/i18n/tenantMoves'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addPerson, addRole, addSpace, addTenant, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'
import { expectCompactHit } from '@/testing/touch'
import { expectReadByKeyboard, expectScrollingBody } from '@/testing/dialogs'

// "Move to another organization" on a space of the administration: the dry run that runs by itself whenever the target
// or the owner changes, what it says, when the confirmation is held back, and the job that follows.

beforeAll(() => {
  installDomShims()
  pollMs.value = 20
})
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
const text = () => document.body.textContent ?? ''
const dlg = () => document.querySelector<HTMLElement>('[data-slot="move-tenant-dialog"]')!
const plan = () => document.querySelector<HTMLElement>('[data-slot="move-plan"]')
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].findLast((e) => e.textContent?.trim() === label)!
const sentTo = (method: string, prefix: string) =>
  m!.requests.filter((r) => r.method === method && r.url.startsWith(prefix))
const bodies = () =>
  sentTo('POST', '/api/admin/spaces/').map((r) => JSON.parse(r.body ?? '{}') as Record<string, unknown>)
const confirm = () => buttonIn(dlg(), tmv.space.confirm)!

let acme = ''
let globex = ''
let spaceId = ''

const basePlan = (extra: Partial<SpaceMovePlan> = {}): SpaceMovePlan => ({
  dryRun: true,
  space: { id: spaceId, name: '手册' },
  from: { id: acme, name: 'Acme' },
  to: { id: globex, name: 'Globex' },
  removed: [],
  removedCount: 0,
  keptCount: 2,
  groups: [],
  groupCount: 0,
  ownerRequired: false,
  storage: { move: false, from: 'server', to: 'server', blocked: false, bytes: 0 },
  quota: { ok: true },
  publishing: { off: false, site: false, githubPages: false },
  ...extra,
})

async function open(scene?: (d: FixtureData) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        acme = addTenant(d, 'acme', 'Acme').id
        globex = addTenant(d, 'globex', 'Globex').id
        const s = addSpace(d, '手册')
        s.tenant = acme
        d.admin.spaceExtra[s.info.id] = { ...(d.admin.spaceExtra[s.info.id] ?? {}), tenant: acme }
        spaceId = s.info.id
        // The one person of the target who can be named the owner.
        const owner = addPerson(d, 'newowner')
        d.admin.members[globex] = [
          {
            userId: owner.id,
            role: 'member',
            via: '',
            state: 'active',
            emergency: false,
            joined: '2026-11-20T08:00:00Z',
          },
        ]
        scene?.(d)
      },
    },
    entries: ['/admin/spaces'],
  })
  await settle(() => document.querySelector('tbody tr[data-space]') !== null, 'the spaces')
}
async function openDialog() {
  const trigger = byLabel(ta.spaces.moreFor('手册')) as HTMLElement
  await click(trigger)
  await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
  await click(menuItem(tmv.space.action))
  await settle(() => dlg() !== null, 'the dialog')
}
const targetSelect = () => dlg().querySelector<HTMLSelectElement>(`select[aria-label="${tmv.space.target}"]`)!
async function choose(tenant: string) {
  await settle(() => [...targetSelect().options].some((o) => o.value === tenant), 'the target is offered')
  await type(targetSelect(), tenant)
}

describe('Move to another organization', () => {
  it('says of attachments that stay where they are, and does not start with those the target cannot have', async () => {
    await open()
    const at = { place: 'repository' as const, files: 3, bytes: 2048 }
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan({ attachments: { ...at, blocked: false } }))
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(plan()!.textContent).toContain(tmv.space.attachments(3, '2 KB'))
    expect(confirm().disabled).toBe(false)
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan({ attachments: { ...at, blocked: true } }))
    await choose('personal')
    await settle(() => plan()?.textContent?.includes(tmv.space.attachmentsBlocked) === true, 'why not')
    expect(confirm().disabled).toBe(true)
  })

  it('offers the other organizations and the personal spaces, never the space’s own organization', async () => {
    await open()
    await openDialog()
    await settle(() => targetSelect().options.length > 2, 'the organizations')
    const values = [...targetSelect().options].map((o) => o.value)
    expect(values).toContain(globex)
    expect(values).toContain('personal')
    expect(values).not.toContain(acme)
    expect([...targetSelect().options].find((o) => o.value === 'personal')!.textContent).toBe(tmv.space.personal)
    // Nothing is asked until a target is chosen, and confirming waits for the answer.
    expect(sentTo('POST', '/api/admin/spaces/')).toHaveLength(0)
    expect(confirm().disabled).toBe(true)
  })

  it('runs the dry run by itself when the target is chosen, and shows who loses access, groups, storage and publishing', async () => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/admin/spaces/:id/move-tenant',
      basePlan({
        removed: [
          { id: 'u1', username: 'wu', name: '吴', role: 'editor' },
          { id: 'u2', username: 'li', name: '李', role: 'viewer' },
        ],
        removedCount: 5,
        keptCount: 1,
        groups: [{ id: 'g1', name: 'Engineering', role: 'editor' }],
        groupCount: 1,
        storage: { move: true, from: 'tenant', to: 'server', blocked: false, bytes: 2048 },
        publishing: { off: true, site: true, githubPages: false },
      }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const t = plan()!.textContent ?? ''
    expect(t).toContain(tmv.space.removedTitle(5))
    expect(t).toContain('吴')
    expect(t).toContain('wu')
    expect(t).toContain(tmv.space.roles.editor)
    expect(t).toContain(tmv.space.roles.viewer)
    expect(t).toContain(tmv.space.removedMore(3))
    expect(t).toContain(tmv.space.groupsTitle(1))
    expect(t).toContain('Engineering')
    expect(t).toContain(tmv.space.storageMove(tmv.space.storagePlaces.tenant, tmv.space.storagePlaces.server, '2 KB'))
    expect(t).toContain(tmv.space.quotaOk)
    expect(t).toContain(tmv.space.publishingOff)
    expect(bodies()).toEqual([{ tenant: globex, dryRun: true }])
    expect(confirm().disabled).toBe(false)
  })

  // The plan has a member and a group with the role `role`.
  const held = (role: string) =>
    basePlan({
      removed: [{ id: 'u1', username: 'wu', name: '吴', role }],
      removedCount: 1,
      groups: [{ id: 'g1', name: 'Engineering', role }],
      groupCount: 1,
    })
  const rows = () =>
    ['move-removed', 'move-groups'].map((s) => plan()!.querySelector(`[data-slot="${s}"] li`)!.textContent ?? '')
  const roleLists = () => sentTo('GET', `/api/admin/tenants/${acme}/roles`)

  it('names a role of the organization that a member or a group holds', async () => {
    let role = ''
    await open((d) => {
      role = addRole(d, acme, { name: '审校', scope: 'space' }).id
    })
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', held(role))
    await openDialog()
    await choose(globex)
    await settle(() => plan()?.textContent?.includes('审校') === true, 'the name')
    for (const row of rows()) {
      expect(row).toContain('审校')
      expect(row).not.toContain(role)
    }
  })

  it('says it is a custom role when the role is gone by then', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', held('01JRGONE01'))
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && roleLists().length === 1, 'the plan and the roles')
    await act(async () => {})
    for (const row of rows()) {
      expect(row).toContain(tr.space.unknown)
      expect(row).not.toContain('01JRGONE01')
    }
  })

  it('says it is a custom role when the roles may not be read', async () => {
    let role = ''
    await open((d) => {
      role = addRole(d, acme, { name: '审校', scope: 'space' }).id
    })
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', held(role))
    m!.fx.fail('GET', '/api/admin/tenants/:tenant/roles', 403, { code: 'feature_off' })
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && roleLists().length === 1, 'the plan and the refusal')
    await act(async () => {})
    for (const row of rows()) {
      expect(row).toContain(tr.space.unknown)
      expect(row).not.toContain(role)
    }
  })

  it('does not ask for the roles when only built-in ones are held', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', held('editor'))
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    for (const row of rows()) expect(row).toContain(tmv.space.roles.editor)
    expect(roleLists()).toHaveLength(0)
  })

  it('holds the confirmation back while the owner is required and none is chosen, and asks again with the owner', async () => {
    let newOwner = ''
    await open((d) => {
      newOwner = d.auth.users.find((u) => u.username === 'newowner')!.id
    })
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan({ ownerRequired: true }))
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(plan()!.textContent).toContain(tmv.space.ownerRequired)
    expect(dlg().querySelector('[data-slot="move-owner"]')!.textContent).toContain(tmv.space.ownerMark)
    expect(confirm().disabled).toBe(true)
    // The owner is chosen among the people of the target; the new answer no longer needs one.
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan({ ownerRequired: false }))
    const pick = dlg().querySelector<HTMLSelectElement>(`select[aria-label="${tmv.space.owner}"]`)!
    await settle(() => [...pick.options].some((o) => o.value === newOwner), 'people to choose')
    await type(pick, newOwner)
    await settle(() => bodies().length === 2 && !confirm().disabled, 'the plan with the owner')
    expect(bodies()[1]).toEqual({ tenant: globex, owner: newOwner, dryRun: true })
    expect(sentTo('GET', '/api/users?').some((r) => r.url.includes(`tenant=${globex}`))).toBe(true)
  })

  it('shows an error line and holds the confirmation back when the quota is not ok', async () => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/admin/spaces/:id/move-tenant',
      basePlan({ quota: { ok: false, quota: 'spaces', scope: 'tenant', limit: 1, used: 1 } }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const line = plan()!.querySelector<HTMLElement>('[data-slot="move-quota"]')!
    expect(line.getAttribute('role')).toBe('alert')
    expect(line.textContent).toBe(tmv.space.quotaOver(tmv.quotas.spaces, '1', '1'))
    expect(confirm().disabled).toBe(true)
  })

  it('warns when the storage cannot be moved and holds the confirmation back', async () => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/admin/spaces/:id/move-tenant',
      basePlan({ storage: { move: true, from: 'own', to: 'tenant', blocked: true, bytes: 10 } }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(plan()!.querySelector('[data-slot="move-storage"]')!.textContent).toContain(
      tmv.space.storageBlocked(tmv.space.storagePlaces.own, tmv.space.storagePlaces.tenant),
    )
    expect(confirm().disabled).toBe(true)
  })

  it('sends the real request with the right body, follows the job to done and lists what failed', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && !confirm().disabled, 'the plan')
    const job = (state: string, done: number, failed: unknown[] = []) => ({
      job: { id: 'JBMV', kind: 'tenant.move', subject: spaceId, state, total: 3, done, failed },
    })
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', job('queued', 0), { status: 202, times: 1 })
    m!.fx.reply('GET', '/api/admin/jobs/:id', job('done', 2, [{ id: 'u1', error: 'busy', code: 'busy' }]))
    m!.fx.reply('GET', '/api/admin/jobs/:id', job('running', 1), { times: 1 })
    await click(confirm())
    await settle(() => document.querySelector('[data-slot="job"]') !== null, 'the progress')
    await settle(() => document.querySelector('[data-slot="job"]')?.getAttribute('data-state') === 'done', 'done')
    expect(bodies().at(-1)).toEqual({ tenant: globex })
    expect(dlg().querySelector('[data-slot="job-failed"]')!.textContent).toContain(tg.errors.busy)
    expect(buttonIn(dlg(), tmv.space.close)!.disabled).toBe(false)
  })

  it('shows what the server refuses in plain words, and stays on the plan', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && !confirm().disabled, 'the plan')
    m!.fx.fail('POST', '/api/admin/spaces/:id/move-tenant', 507, { code: 'quota_exceeded' }, { times: 1 })
    await click(confirm())
    await settle(() => dlg().querySelector('[role="alert"]') !== null, 'the refusal')
    expect(document.querySelector('[data-slot="job"]')).toBeNull()
    expect(confirm()).toBeDefined()
  })

  it('has touch-sized buttons and a select, and scrolls between its title and its buttons, which stay in view', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/spaces/:id/move-tenant', basePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(targetSelect().className).toContain('pointer-coarse:h-9')
    expectCompactHit(confirm())
    expectScrollingBody(dlg(), [targetSelect(), plan()!], confirm())
    expectReadByKeyboard(plan()!)
    expect(text()).toContain(tmv.space.title('手册'))
  })

  it('moves the space with the mock server: the job runs to done and the space is in the target', async () => {
    await open()
    await openDialog()
    await choose(globex)
    // Nobody who owns it stays in Globex, so the mock asks for an owner among the people of the target.
    await settle(() => plan() !== null, 'the plan')
    expect(confirm().disabled).toBe(true)
    const pick = dlg().querySelector<HTMLSelectElement>(`select[aria-label="${tmv.space.owner}"]`)!
    await settle(() => [...pick.options].some((o) => o.textContent?.includes('newowner')), 'people to choose')
    await type(pick, [...pick.options].find((o) => o.textContent?.includes('newowner'))!.value)
    await settle(() => plan() !== null && !confirm().disabled, 'the plan with the owner')
    await click(confirm())
    await settle(() => document.querySelector('[data-slot="job"]') !== null, 'the progress')
    await settle(() => document.querySelector('[data-slot="job"]')?.getAttribute('data-state') === 'done', 'done', 400)
    await act(async () => {})
    const row = document.querySelector<HTMLElement>('tbody tr[data-space]')
    expect(row).not.toBeNull()
    const moved = m!.fx.data.spaces.find((s) => s.info.id === spaceId)!
    expect(moved.tenant).toBe(globex)
    expect(m!.fx.data.area.members[spaceId].map((x) => x.role)).toEqual(['owner'])
  })
})
