// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { pollMs } from '@/api/manage'
import type { TenantMergePlan } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tg } from '@/i18n/manage'
import { tt } from '@/i18n/tenants'
import { tm } from '@/i18n/moves'
import { tmv } from '@/i18n/tenantMoves'
import { tenantMovesEn } from '@/i18n/tenantMoves/en-US'
import { tenantMovesZhCN } from '@/i18n/tenantMoves/zh-CN'
import { click, installDomShims, mount, openTenantPage, settle, type, type FxMounted } from '@/testing/harness'
import { addSpace, addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'
import { expectCompactHit } from '@/testing/touch'
import { expectReadByKeyboard, expectScrollingBody } from '@/testing/dialogs'

// "Merge into…" on an organization's page in the site console: the dry run, the list of what will not carry over, the
// extra confirmation, and the job that follows.

beforeAll(() => {
  installDomShims()
  pollMs.value = 20
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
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
const dlg = () => document.querySelector<HTMLElement>('[data-slot="merge-tenant-dialog"]')!
const plan = () => document.querySelector<HTMLElement>('[data-slot="merge-plan"]')
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined
const button = (label: string) => buttonIn(document, label) ?? null
const sentTo = (method: string, prefix: string) =>
  m!.requests.filter((r) => r.method === method && r.url.startsWith(prefix))
const bodies = () =>
  sentTo('POST', '/api/admin/tenants/')
    .filter((r) => r.url.endsWith('/merge-into'))
    .map((r) => JSON.parse(r.body ?? '{}') as Record<string, unknown>)

let acme = ''
let globex = ''

const mergePlan = (extra: Partial<TenantMergePlan> = {}): TenantMergePlan => ({
  dryRun: true,
  source: { id: acme, name: 'Acme' },
  target: { id: globex, name: 'Globex' },
  members: { total: 4, alsoInTarget: 2, raised: 1 },
  groups: { total: 1, renamed: 1 },
  spaces: { total: 1, bytes: 0, pages: 0 },
  invitations: 1,
  requests: 1,
  quota: { ok: true },
  notCarried: {
    settings: ['registration.mode'],
    providers: [{ id: 'p1', name: 'Acme SSO' }],
    domains: ['acme.example'],
    hosts: ['docs.acme.example'],
    roles: 2,
    storageTargets: 1,
  },
  ...extra,
})

async function open() {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        acme = addTenant(d, 'acme', 'Acme').id
        globex = addTenant(d, 'globex', 'Globex').id
      },
    },
    entries: ['/admin/tenants'],
  })
  await openTenantPage(`${tt.list.open}: Acme`, tt.detail.tabs.danger)
  await settle(() => button(tmv.merge.action) !== null, 'the merge action')
}
async function openDialog() {
  await click(button(tmv.merge.action))
  await settle(() => dlg() !== null, 'the dialog')
}
const targetSelect = () => dlg().querySelector<HTMLSelectElement>(`select[aria-label="${tmv.merge.target}"]`)!
async function choose(tenant: string) {
  await settle(() => [...targetSelect().options].some((o) => o.value === tenant), 'the target is offered')
  await type(targetSelect(), tenant)
}
const proceed = () => buttonIn(dlg(), tmv.merge.confirm)!

describe('Merge into…', () => {
  it('offers the other organizations only: not itself, not the personal home', async () => {
    await open()
    await openDialog()
    await settle(() => targetSelect().options.length > 1, 'the organizations')
    const values = [...targetSelect().options].map((o) => o.value).filter(Boolean)
    expect(values).toEqual([globex])
    expect(sentTo('POST', '/api/admin/tenants/')).toHaveLength(0)
    expect(proceed().disabled).toBe(true)
  })

  it('names the spaces whose attachments cannot come along, and does not go on', async () => {
    await open()
    const at = { place: 'repository' as const, message: '' }
    m!.fx.reply(
      'POST',
      '/api/admin/tenants/:id/merge-into',
      mergePlan({
        blockers: [
          { ...at, space: 'S1', name: '手册', reason: 'attachments_not_allowed', files: 3, bytes: 2048 },
          { ...at, space: 'S2', name: 'Films', reason: 'attachments_unreachable', files: null, bytes: null },
        ],
        blockerCount: 5,
      }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const text = plan()!.querySelector('[data-slot="merge-blockers"]')!.textContent!
    expect(text).toContain(tmv.merge.blockers(5))
    expect(text).toContain(
      tmv.merge.blocker('手册', tm.failures.attachments_not_allowed, tmv.merge.blockerFiles(3, '2 KB')),
    )
    expect(text).toContain(tmv.merge.blocker('Films', tm.failures.attachments_unreachable, ''))
    expect(text).toContain(tmv.merge.blockersMore(3))
    expect(text).toContain(tmv.merge.blockersHelp)
    expect(text).not.toContain(tmv.merge.blockersOwn)
    expect(proceed().disabled).toBe(true)
  })

  it('names the spaces that would leave a repository of their own', async () => {
    await open()
    const at = { place: 'space' as const, files: null, bytes: null, message: '' }
    m!.fx.reply(
      'POST',
      '/api/admin/tenants/:id/merge-into',
      mergePlan({ blockers: [{ ...at, space: 'S1', name: '手册', reason: 'one_way' }], blockerCount: 1 }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const text = plan()!.querySelector('[data-slot="merge-blockers"]')!.textContent!
    expect(text).toContain(tmv.merge.blocker('手册', tm.blockers.one_way, ''))
    expect(text).toContain(tmv.merge.blockersOwn)
    expect(text).not.toContain(tmv.merge.blockersHelp)
    expect(proceed().disabled).toBe(true)
  })

  it('is not offered to a tenant administrator', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          addTenant(d, 'acme', 'Acme')
          asTenantAdmin(d)
        },
      },
      entries: ['/admin/tenants'],
    })
    await settle(() => document.querySelector('[data-slot="admin-main"]') !== null, 'the page')
    expect(button(tmv.merge.action)).toBeNull()
  })

  it('runs the dry run when the target is chosen and shows the counts, the quota and what will not carry over', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', mergePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const t = plan()!.textContent ?? ''
    expect(t).toContain(tmv.merge.people(4, 2, 1))
    expect(t).toContain(tmv.merge.groups(1, 1))
    expect(t).toContain(tmv.merge.spaces(1, '0 B', 0))
    expect(t).toContain(tmv.merge.ended(1, 1))
    expect(t).toContain(tmv.merge.quotaOk)
    const not = plan()!.querySelector<HTMLElement>('[data-slot="merge-not-carried"]')!
    expect(not.textContent).toContain(tmv.merge.notCarried)
    for (const part of [tt.settings.names['registration.mode'], 'Acme SSO', 'acme.example', 'docs.acme.example']) {
      expect(not.textContent).toContain(part)
    }
    expect(not.textContent).toContain(tmv.merge.roles(2))
    expect(not.textContent).toContain(tmv.merge.storageTargets(1))
    expect(t).toContain(tmv.merge.release)
    expect(bodies()).toEqual([{ target: globex, dryRun: true }])
    expect(proceed().disabled).toBe(false)
  })

  // The settings the plan lists, as [the heading of a category, the names under it].
  const settings = () =>
    [...plan()!.querySelectorAll('[data-slot="merge-setting-group"]')].map((g) => [
      g.querySelector('[data-slot="merge-setting-category"]')!.textContent,
      [...g.querySelectorAll('li')].map((li) => li.textContent),
    ])
  async function planWith(keys: string[]) {
    await open()
    const p = mergePlan()
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', {
      ...p,
      notCarried: { ...p.notCarried, settings: keys },
    })
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
  }

  it('names the settings as the settings page does, under its categories and in their order', async () => {
    const { names, groups } = tt.settings
    const keys = ['audit.signins', 'thirdParty.access', 'features.scim', 'signin.lockout.scope']
    await planWith(keys)
    expect(settings()).toEqual([
      [groups.features, [names['features.scim']]],
      [groups.thirdParty, [names['thirdParty.access']]],
      [groups.signin, [names['signin.lockout.scope']]],
      [groups.audit, [names['audit.signins']]],
    ])
    for (const k of keys) expect(plan()!.textContent).not.toContain(k)
  })

  it('shows the key of a setting it has no name for', async () => {
    await planWith(['features.fromLater', 'later.thing'])
    expect(settings()).toEqual([
      [tt.settings.groups.features, ['features.fromLater']],
      ['later', ['later.thing']],
    ])
  })

  const ends = () => plan()!.querySelector<HTMLElement>('[data-slot="merge-open-ends"]')
  it.each([1, 3])('says how many spaces stop being open to the organization (%i)', async (n) => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/admin/tenants/:id/merge-into',
      mergePlan({ spaces: { total: 5, bytes: 0, pages: 0, open: n } }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(ends()?.textContent).toBe(tmv.merge.openEnds(n, 'Acme'))
    expect(proceed().disabled).toBe(false)
  })

  // Left out by a server that does not say.
  it.each([0, undefined])('says nothing of open spaces when none is (%s)', async (n) => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/admin/tenants/:id/merge-into',
      mergePlan({ spaces: { total: 5, bytes: 0, pages: 0, open: n } }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(ends()).toBeNull()
  })

  it('words one open space and several', () => {
    expect(tenantMovesEn.merge.openEnds(1, 'Acme')).toBe('1 space will no longer be open to Acme.')
    expect(tenantMovesEn.merge.openEnds(3, 'Acme')).toBe('3 spaces will no longer be open to Acme.')
    expect(tenantMovesZhCN.merge.openEnds(3, 'Acme')).toBe('3 个空间将不再对 Acme 开放。')
    expect(tenantMovesZhCN.merge.openEnds(3, '示例公司')).toBe('3 个空间将不再对示例公司开放。')
  })

  it('counts the open spaces of the source with the mock server', async () => {
    await open()
    for (const access of ['read', 'edit', 'none'] as const) {
      const s = addSpace(m!.fx.data, access)
      s.tenant = acme
      s.access = access
    }
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(ends()?.textContent).toBe(tmv.merge.openEnds(2, 'Acme'))
  })

  it('holds the confirmation back when the quota is not ok, with an error line', async () => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/admin/tenants/:id/merge-into',
      mergePlan({ quota: { ok: false, quota: 'bytes', scope: 'tenant', limit: 10, used: 12 } }),
    )
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const line = plan()!.querySelector<HTMLElement>('[data-slot="merge-quota"]')!
    expect(line.getAttribute('role')).toBe('alert')
    expect(line.textContent).toBe(tmv.merge.quotaOver(tmv.quotas.bytes, '12 B', '10 B'))
    expect(proceed().disabled).toBe(true)
  })

  it('asks once more, saying the source is disabled and goes to the recycle bin, and sends nothing before that', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', mergePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && !proceed().disabled, 'the plan')
    await click(proceed())
    await settle(() => buttonIn(dlg(), tmv.merge.confirmAgain) !== undefined, 'the extra confirmation')
    expect(dlg().textContent).toContain(tmv.merge.sure('Acme', 'Globex'))
    expect(bodies()).toEqual([{ target: globex, dryRun: true }])
    // Back returns to the plan without sending anything.
    await click(buttonIn(dlg(), tmv.merge.back))
    await settle(() => buttonIn(dlg(), tmv.merge.confirm) !== undefined, 'the plan again')
    expect(bodies()).toHaveLength(1)
  })

  it('sends the real request after the extra confirmation, follows the job and lists what failed', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', mergePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && !proceed().disabled, 'the plan')
    await click(proceed())
    await settle(() => buttonIn(dlg(), tmv.merge.confirmAgain) !== undefined, 'the extra confirmation')
    const job = (state: string, done: number, failed: unknown[] = []) => ({
      job: { id: 'JBMG', kind: 'tenant.merge', subject: acme, state, total: 3, done, failed },
    })
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', job('queued', 0), { status: 202, times: 1 })
    m!.fx.reply('GET', '/api/admin/jobs/:id', job('done', 2, [{ id: 'sp1', error: 'busy', code: 'busy' }]))
    m!.fx.reply('GET', '/api/admin/jobs/:id', job('running', 1), { times: 1 })
    await click(buttonIn(dlg(), tmv.merge.confirmAgain))
    await settle(() => document.querySelector('[data-slot="job"]') !== null, 'the progress')
    await settle(() => document.querySelector('[data-slot="job"]')?.getAttribute('data-state') === 'done', 'done')
    expect(bodies().at(-1)).toEqual({ target: globex, dryRun: false })
    expect(dlg().querySelector('[data-slot="job-failed"]')!.textContent).toContain(tg.errors.busy)
  })

  it('has touch-sized controls, and scrolls between its title and its buttons, which stay in view', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', mergePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    expect(targetSelect().className).toContain('pointer-coarse:h-9')
    expectCompactHit(proceed())
    expectScrollingBody(dlg(), [targetSelect(), plan()!], proceed())
    expectReadByKeyboard(plan()!)
  })

  it('starts at its first line when the plan takes the focus by the keyboard, and stays where it is for a click', async () => {
    await open()
    m!.fx.reply('POST', '/api/admin/tenants/:id/merge-into', mergePlan())
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null, 'the plan')
    const box = plan()!
    const asked: unknown[] = []
    box.scrollIntoView = (how) => void asked.push(how)
    let keyboard = false
    box.matches = ((s: string) =>
      s === ':focus-visible' ? keyboard : Element.prototype.matches.call(box, s)) as typeof box.matches
    await act(async () => box.focus())
    expect(asked).toEqual([])
    await act(async () => targetSelect().focus())
    keyboard = true
    await act(async () => box.focus())
    expect(asked).toEqual([{ block: 'start' }])
  })

  it('merges with the mock server: the job runs to done and the source is disabled', async () => {
    await open()
    await openDialog()
    await choose(globex)
    await settle(() => plan() !== null && !proceed().disabled, 'the plan')
    await click(proceed())
    await click(buttonIn(dlg(), tmv.merge.confirmAgain))
    await settle(() => document.querySelector('[data-slot="job"]')?.getAttribute('data-state') === 'done', 'done', 400)
    const t = m!.fx.data.admin.tenants.find((x) => x.id === acme)!
    expect(t.disabled).toBe(true)
    expect(m!.fx.data.admin.recycle.some((r) => r.kind === 'tenant' && r.name === 'Acme')).toBe(true)
  })
})
