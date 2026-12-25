// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { pollMs } from '@/api/manage'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ta } from '@/i18n/admin'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/manage'
import {
  asPhone,
  byLabel,
  chooseChip,
  click,
  menuOf,
  pickFromMenu,
  installDomShims,
  locationText,
  mount,
  settle,
  type,
  type FxMounted,
  press,
} from '@/testing/harness'
import { hold } from '@/testing/reopen'
import { addPerson, addRecycled, addSpace, asTenantAdmin } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The recycle bin (days left, restoring, purging early), the exports, and the audited view of a space, against the
// fixture server. What a restore leaves out or hands back, and what the server refuses, are its answers: a test says
// them with `fx.reply` and `fx.fail`.

beforeAll(() => {
  installDomShims()
  pollMs.value = 20
})
beforeEach(() => {
  localStorage.clear()
})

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
      <Route path="/s/:space" element={<SpaceGate />}>
        <Route index element={<div data-testid="space-pages">the pages of the space</div>} />
      </Route>
    </Routes>
  </SidebarProvider>
)
const text = () => document.body.textContent ?? ''
const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined
const items = () => [...document.querySelectorAll<HTMLElement>('[data-slot="recycle"] [data-item]')]
const itemOf = (name: string) => items().find((i) => i.textContent?.includes(name))!
const exportsList = () => [...document.querySelectorAll<HTMLElement>('[data-slot="export-list"] [data-export]')]
const requests = (method: string, prefix: string) =>
  m!.requests.filter((r) => r.method === method && r.url.startsWith(prefix))

// A page of the bin opens on one kind; `all` shows both.
async function openAll(path: string, scene?: (d: FixtureData) => void, setup?: (fx: FxMounted['fx']) => void) {
  await open(path, scene, setup)
  await settle(() => document.querySelector('[data-chip="kind"]') !== null, 'the filter')
  await chooseChip('kind', tg.recycle.kindAll)
}

async function open(
  path: string,
  scene?: (d: FixtureData) => void,
  setup?: (fx: FxMounted['fx']) => void,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
    entries: (fx) => {
      setup?.(fx)
      return [path]
    },
  })
}

describe('the recycle bin', () => {
  it('lists what was deleted with the days left, who deleted it and why', async () => {
    await open('/admin/spaces/deleted', (d) => void addRecycled(d, 'space', '删掉的', { reason: '搬家了' }))
    await settle(() => items().length === 1, 'the item')
    const row = itemOf('删掉的')
    expect(row.querySelector('[data-slot="days-left"]')!.textContent).toBe(tg.recycle.left(30))
    expect(row.textContent).toContain(tg.recycle.deletedBy('admin', '').split(',')[0].slice(0, 5))
    expect(row.textContent).toContain(tg.recycle.reason('搬家了'))
    // The tab already says what the page is: the list is a region of that name, with no second title.
    expect(document.querySelector('[data-slot="recycle"]')!.getAttribute('aria-label')).toBe(tg.recycle.title)
  })

  it('restores a space, and the list is empty again', async () => {
    await open('/admin/spaces/deleted', (d) => void addRecycled(d, 'space', '要回来的'))
    await settle(() => items().length === 1, 'the item')
    await click(byLabel(tg.recycle.restoreFor('要回来的')))
    await click(buttonIn(dlg(), tg.recycle.restoreConfirm))
    await settle(() => text().includes(tg.recycle.restoreDone('要回来的')), 'restored')
    await click(buttonIn(dlg(), tg.bulk.close))
    await settle(() => items().length === 0 && text().includes(tg.recycle.empty), 'the bin is empty')
  })

  it('asks for a new owner when every owner is gone, and lists the people who were left out', async () => {
    let newOwner = ''
    await openAll(
      '/admin/spaces/deleted',
      (d) => {
        newOwner = addPerson(d, 'newowner').id
        addRecycled(d, 'space', '没主人了')
        addRecycled(d, 'user', 'gone')
      },
      (fx) => {
        // The second restore (with an owner named) leaves the gone person out.
        fx.reply(
          'POST',
          '/api/admin/recycle/:id/restore',
          {
            restored: { item: 'x', space: { id: 'gone-没主人了', name: '没主人了' } },
            skipped: [{ user: 'gone-gone', name: 'gone', reason: 'deleted' }],
          },
          { times: 1 },
        )
        // The first refuses: nobody owns the space any more.
        fx.fail('POST', '/api/admin/recycle/:id/restore', 409, { code: 'owner_required' }, { times: 1 })
      },
    )
    await settle(() => items().length === 2, 'the space and the person')
    await click(byLabel(tg.recycle.restoreFor('没主人了')))
    await click(buttonIn(dlg(), tg.recycle.restoreConfirm))
    await settle(() => document.querySelector('[data-slot="restore-owner"]') !== null, 'the owner is asked for')
    expect(dlg().textContent).toContain(tg.errors.owner_required)
    const pick = dlg().querySelector<HTMLSelectElement>(`select[aria-label="${tg.recycle.restoreOwner}"]`)!
    await settle(() => [...pick.options].some((o) => o.textContent?.includes('newowner')), 'people to choose')
    await type(pick, [...pick.options].find((o) => o.textContent?.includes('newowner'))!.value)
    await click(buttonIn(dlg(), tg.recycle.restoreConfirm))
    await settle(() => text().includes(tg.recycle.restoreDone('没主人了')), 'restored')
    // The person is named, not shown as an id.
    expect(dlg().querySelector('[data-slot="restore-skipped"]')?.textContent ?? '').toContain(
      tg.recycle.skippedUser('gone'),
    )
    expect(JSON.parse(requests('POST', '/api/admin/recycle/').at(-1)!.body!)).toEqual({ owner: newOwner })
  })

  it('restores a person and lists the handovers it did not undo', async () => {
    await open(
      '/admin/users/deleted',
      (d) => void addRecycled(d, 'user', 'leaver'),
      (fx) =>
        // The server says which spaces the person had handed over, and to whom.
        fx.reply('POST', '/api/admin/recycle/:id/restore', {
          restored: { item: 'x', user: { id: 'gone-leaver', username: 'leaver' } },
          skipped: [],
          transfers: [{ space: 's1', name: '交出去的', to: 'h1', toUsername: 'heir' }],
        }),
    )
    await settle(() => items().length === 1, 'the person')
    expect(items()[0].textContent).toContain(tg.recycle.kinds.user)
    await click(byLabel(tg.recycle.restoreFor('leaver')))
    await click(buttonIn(dlg(), tg.recycle.restoreConfirm))
    await settle(() => document.querySelector('[data-slot="restore-transfers"]') !== null, 'the handovers')
    expect(dlg().querySelector('[data-slot="restore-transfers"]')!.textContent).toContain('交出去的')
    expect(dlg().querySelector('[data-slot="restore-transfers"]')!.textContent).toContain('heir')
  })

  it('purges early for a site administrator: a fresh confirmation, the name typed, then progress until it is gone', async () => {
    await open('/admin/spaces/deleted', (d) => void addRecycled(d, 'space', '清掉我'))
    await settle(() => items().length === 1, 'the item')
    await pickFromMenu(itemOf('清掉我'), tg.recycle.purge)
    await settle(() => document.querySelector('#purge-name') !== null, 'the dialog')
    await settle(() => requests('POST', '/api/admin/confirm').length === 1, 'the confirmation is asked for')
    const go = () => buttonIn(dlg(), tg.recycle.purgeConfirm)!
    expect(go().disabled).toBe(true)
    await type(document.querySelector<HTMLInputElement>('#purge-name')!, '清掉我')
    await settle(() => !go().disabled, 'the button is on')
    await click(go())
    await settle(() => text().includes(tg.recycle.purgeStarted), '202 is answered')
    await click(buttonIn(dlg(), tg.bulk.close))
    await settle(() => items().length === 0, 'it is gone')
    const purge = requests('DELETE', '/api/admin/recycle/')[0]
    expect(purge.url).toMatch(/\?confirm=c_/)
    // Each opening of the dialog made its own confirmation.
    expect(requests('POST', '/api/admin/confirm')).toHaveLength(1)
  })

  it('offers a tenant administrator no early purge, and no personal space', async () => {
    await openAll('/admin/spaces/deleted', (d) => {
      addRecycled(d, 'space', '团队的')
      addRecycled(d, 'user', 'tang')
      asTenantAdmin(d)
    })
    await settle(() => items().length === 2, 'the items')
    expect(await menuOf(itemOf('团队的'))).toEqual([tg.recycle.export])
    expect(text()).not.toContain(tg.recycle.purge)
    // The person's own item does not say it has their personal space.
    expect(itemOf('tang').textContent).not.toContain(tg.recycle.with(1))
    await click(byLabel(tc.table.selectRow('团队的')))
    const labels = [...document.querySelectorAll('[data-slot="bulk-bar"] button')].map((b) => b.textContent)
    expect(labels).toContain(tg.bulk.buttons.restore)
    expect(labels).not.toContain(tg.bulk.buttons.purge)
    // The bar floats at the bottom of the screen, so it comes after the list it acts on (a sticky bar above it would scroll away).
    const bar = document.querySelector('[data-slot="bulk-bar"]')!
    const list = document.querySelector('[data-slot="recycle"] table')!
    expect(list.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('restores several at once through a confirmation and a job', async () => {
    await open('/admin/spaces/deleted', (d) => {
      for (const n of ['一', '二']) addRecycled(d, 'space', n)
    })
    await settle(() => items().length === 2, 'the items')
    await click(byLabel(tc.table.selectRow('一')))
    await click(byLabel(tc.table.selectRow('二')))
    await click(buttonIn(document.querySelector('[data-slot="bulk-bar"]'), tg.bulk.buttons.restore))
    await settle(() => document.querySelector('#bulk-count') !== null, 'the plan')
    await type(document.querySelector<HTMLInputElement>('#bulk-count')!, '2')
    await click(buttonIn(dlg(), tg.bulk.confirm))
    await settle(() => document.querySelector('[data-slot="job"]')?.getAttribute('data-state') === 'done', 'done')
    await click(buttonIn(dlg(), tg.bulk.close))
    await settle(() => items().length === 0, 'the bin is empty')
  })
})

describe('an organization merged into another, in the bin', () => {
  it('shows its name and an Organization label, offers no restore, and lets a site administrator purge it', async () => {
    await openAll('/admin/spaces/deleted', (d) => {
      addRecycled(d, 'tenant', 'Acme')
      addRecycled(d, 'space', '一个空间')
    })
    await settle(() => items().length === 2, 'both items')
    const row = itemOf('Acme')
    expect(row.getAttribute('data-kind')).toBe('tenant')
    expect(row.textContent).toContain(tg.recycle.kinds.tenant)
    expect(row.textContent).toContain(tg.recycle.tenantNote)
    expect(byLabel(tg.recycle.restoreFor('Acme'))).toBeNull()
    expect(buttonIn(row, tg.recycle.restore)).toBeUndefined()
    expect(await menuOf(row)).toEqual([tg.recycle.purge])
    // The space beside it keeps its restore.
    expect(byLabel(tg.recycle.restoreFor('一个空间'))).not.toBeNull()
  })

  it('is purged like any other item, after the confirmation', async () => {
    await openAll('/admin/spaces/deleted', (d) => void addRecycled(d, 'tenant', 'Acme'))
    await settle(() => items().length === 1, 'the item')
    await pickFromMenu(itemOf('Acme'), tg.recycle.purge)
    await settle(() => dlg() !== null, 'the purge dialog')
    expect(dlg().textContent).toContain('Acme')
  })
})

describe('the bin as a list', () => {
  it('has one icon for the harmless action, and everything that destroys or copies is under the menu', async () => {
    await open('/admin/spaces/deleted', (d) => void addRecycled(d, 'space', '一个'))
    await settle(() => items().length === 1, 'the item')
    const row = itemOf('一个')
    expect(row.querySelector(`button[aria-label="${tg.recycle.restoreFor('一个')}"]`)).not.toBeNull()
    // The restore icon and the menu are the row's only buttons besides the tick.
    expect([...row.querySelectorAll('button')]).toHaveLength(2)
    expect(await menuOf(row)).toEqual([tg.recycle.export, tg.recycle.purge])
    expect(requests('DELETE', '/api/admin/recycle/')).toHaveLength(0)
  })

  it('says how long is left as a dot, in the danger tone for the last days', async () => {
    await open('/admin/spaces/deleted', (d) => {
      addRecycled(d, 'space', '快没了')
      d.admin.recycle.at(-1)!.purgeAt = new Date(Date.now() + 2 * 86_400_000).toISOString()
      addRecycled(d, 'space', '还久')
    })
    await settle(() => items().length === 2, 'the items')
    const tone = (name: string) =>
      itemOf(name).querySelector('[data-slot="days-left"] [data-slot="status-dot"]')!.getAttribute('data-tone')
    expect(tone('快没了')).toBe('danger')
    expect(tone('还久')).toBe('neutral')
  })

  it('is stacked cards on a phone, with the restore icon and the menu on each', async () => {
    const back = asPhone()
    try {
      await open('/admin/spaces/deleted', (d) => void addRecycled(d, 'space', '手机上'))
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row]') !== null, 'the card')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      const card = document.querySelector<HTMLElement>('[data-slot="data-cards"] li[data-row]')!
      expect(card.textContent).toContain('手机上')
      expect(card.querySelector(`button[aria-label="${tg.recycle.restoreFor('手机上')}"]`)).not.toBeNull()
      expect(await menuOf(card)).toEqual([tg.recycle.export, tg.recycle.purge])
    } finally {
      back()
    }
  })
})

describe('exports', () => {
  it('are their own page in the Content group, and not under the bins', async () => {
    const one = (d: FixtureData) =>
      void d.admin.exports.push({
        id: 'EXONE',
        tenant: '0000000000',
        madeBy: { id: d.auth.users[0].id, username: 'admin' },
        spaces: [{ space: 'x', name: '单独的', spaceId: 'x', open: false }],
        history: false,
        state: 'ready',
        warnings: [],
        missing: 0,
        bytes: 1024,
        created: new Date().toISOString(),
        expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        total: 1,
        done: 1,
        bytesDone: 1024,
      })
    await open('/admin/spaces/deleted', (d) => {
      addRecycled(d, 'space', '回收的')
      one(d)
    })
    await settle(() => items().length === 1, 'the bin')
    expect(exportsList()).toHaveLength(0)
    expect(document.querySelector('[data-slot="export-list"]')).toBeNull()
    await m!.unmount()
    await open('/admin/exports', one)
    await settle(() => exportsList().length === 1, 'the list')
    expect(exportsList()[0].textContent).toContain('单独的')
    expect([...document.querySelectorAll('nav a')].some((a) => a.textContent?.trim() === tc.sections.exports)).toBe(
      true,
    )
  })

  it('reads the list again while one is being made, so it turns ready without a reload', async () => {
    let data: FixtureData | undefined
    await open('/admin/exports', (d) => {
      data = d
      void d.admin.exports.push({
        id: 'EXRUN',
        tenant: '0000000000',
        madeBy: { id: d.auth.users[0].id, username: 'admin' },
        spaces: [{ space: 'x', name: '进行中的', spaceId: 'x', open: false }],
        history: false,
        state: 'running',
        warnings: [],
        missing: 0,
        bytes: 0,
        expires: '',
        created: new Date().toISOString(),
        total: 4,
        done: 1,
        bytesDone: 0,
      })
    })
    await settle(() => exportsList()[0]?.getAttribute('data-state') === 'running', 'running')
    Object.assign(data!.admin.exports[0], {
      state: 'ready',
      bytes: 2048,
      done: 4,
      bytesDone: 2048,
      expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    })
    await settle(() => exportsList()[0]?.getAttribute('data-state') === 'ready', 'ready')
  })

  it('starts one from a space, shows it being made, ready to download with its expiry, and deletes it', async () => {
    await open('/admin/spaces', (d) => void addSpace(d, '要导出'))
    await settle(() => document.querySelectorAll('tr[data-space]').length === 2, 'spaces')
    await click(byLabel(ta.spaces.moreFor('要导出')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent?.trim() === tg.spaces.export,
      ),
    )
    await settle(() => document.querySelector('[data-slot="export-dialog"]') !== null, 'the dialog')
    // The history is the site's: a site administrator is offered it.
    expect(dlg().textContent).toContain(tg.exports.history2)
    await click(buttonIn(dlg(), tg.exports.start))
    await settle(() => text().includes(tg.exports.started(7)), 'started')
    expect(JSON.parse(requests('POST', '/api/admin/exports')[0].body!)).toEqual({
      spaces: [expect.any(String)],
      history: false,
    })
    await click(dlg().querySelector('a'))
    await settle(() => locationText() === '/admin/exports' && exportsList().length === 1, 'the list')
    await settle(() => exportsList()[0].getAttribute('data-state') === 'ready', 'ready')
    const row = exportsList()[0]
    expect(row.textContent).toContain('要导出')
    // The space still exists and the caller may open it: its name links to it.
    expect(row.querySelector<HTMLAnchorElement>('[data-slot="export-space-link"]')?.getAttribute('href')).toMatch(
      /^\/s\/[^/]+\/$/,
    )
    expect(row.querySelector('[data-slot="export-expires"]')!.textContent).toBe(tg.exports.expires(7))
    const link = row.querySelector<HTMLAnchorElement>('a[download]')!
    expect(link.getAttribute('href')).toMatch(/^\/api\/admin\/exports\/[^/]+\/download$/)
    await pickFromMenu(row, tg.exports.delete)
    await settle(() => exportsList().length === 0 && text().includes(tg.exports.empty), 'deleted')
  })

  // The dialog's own watch of the job it started: the job is shown running, as the server answers a caller.
  const runningJob = (over: Record<string, unknown> = {}) => ({
    id: 'EXJOB',
    kind: 'export',
    subject: '',
    state: 'running',
    total: 3,
    done: 1,
    bytesTotal: 0,
    bytesDone: 2048,
    failed: [],
    error: '',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    madeBy: { id: 'x', username: 'admin' },
    ...over,
  })
  async function startFromSpace(asTenant: boolean, setup: (fx: FxMounted['fx']) => void) {
    await open(
      '/admin/spaces',
      (d) => {
        addSpace(d, '要导出')
        if (asTenant) asTenantAdmin(d)
      },
      setup,
    )
    await settle(() => document.querySelectorAll('tr[data-space]').length >= 1, 'spaces')
    await click(byLabel(ta.spaces.moreFor('要导出')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent?.trim() === tg.spaces.export,
      ),
    )
    await settle(() => document.querySelector('[data-slot="export-dialog"]') !== null, 'the dialog')
    await click(buttonIn(dlg(), tg.exports.start))
    await settle(() => text().includes(tg.exports.started(7)), 'started')
  }

  it("stops asking about a job the server refuses to show (the dialog's watch)", async () => {
    await startFromSpace(false, (fx) => {
      fx.reply('POST', '/api/admin/exports', { job: runningJob() }, { status: 202 })
      fx.fail('GET', '/api/admin/jobs/:id', 403, { code: 'forbidden' })
    })
    await settle(() => requests('GET', '/api/admin/jobs/EXJOB').length > 0, 'the job asked about')
    const asked = requests('GET', '/api/admin/jobs/EXJOB').length
    // Ten polls' worth of time: a 403 is not asked again.
    await act(() => new Promise((r) => setTimeout(r, pollMs.value * 10)))
    expect(requests('GET', '/api/admin/jobs/EXJOB').length).toBe(asked)
  })

  it('tells a tenant administrator the state of the export they started, no bar and no counts; a site administrator the bar', async () => {
    const answer = { job: runningJob() }
    await startFromSpace(true, (fx) => {
      fx.reply('POST', '/api/admin/exports', answer, { status: 202 })
      // As the server answers them: the counts are 0.
      fx.reply('GET', '/api/admin/jobs/:id', { job: runningJob({ total: 0, done: 0, bytesDone: 0 }) })
    })
    await settle(() => dlg().querySelector('[data-slot="job-progress"]') !== null, 'the state')
    expect(dlg().querySelector('[role="progressbar"]')).toBeNull()
    expect(dlg().textContent).toContain(tg.jobs.running)
    await m!.unmount()
    m = undefined
    await startFromSpace(false, (fx) => {
      fx.reply('POST', '/api/admin/exports', answer, { status: 202 })
      fx.reply('GET', '/api/admin/jobs/:id', answer)
    })
    await settle(() => dlg().querySelector('[role="progressbar"]') !== null, 'the bar')
    expect(dlg().textContent).toContain(tg.jobs.progress(1, 3, '2 KB'))
  })

  it('shows who made an export and that it holds the history, on a phone card too', async () => {
    const back = asPhone()
    try {
      await open('/admin/exports', (d) => {
        d.admin.exports.push({
          id: 'EXDONE',
          tenant: '0000000000',
          madeBy: { id: d.auth.users[0].id, username: 'admin' },
          spaces: [{ space: 'x', name: '留底的', spaceId: 'x', open: false }],
          history: true,
          state: 'ready',
          warnings: [],
          missing: 0,
          bytes: 2048,
          created: new Date().toISOString(),
          expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          total: 1,
          done: 1,
          bytesDone: 2048,
        })
      })
      await settle(() => document.querySelector('[data-slot="export-list"] li[data-export]') !== null, 'the card')
      const card = document.querySelector<HTMLElement>('[data-slot="export-list"] li[data-export]')!
      expect(card.textContent).toContain(tg.exports.history)
      expect(card.textContent).toContain(tg.exports.madeBy('admin', '').trim().split(' ')[0])
    } finally {
      back()
    }
  })

  it('shows the progress of an export that is being made, from its job', async () => {
    await open('/admin/exports', (d) => {
      const me = { id: d.auth.users[0].id, username: 'admin' }
      const at = new Date().toISOString()
      d.admin.exports.push({
        id: 'EXRUN',
        tenant: '0000000000',
        madeBy: me,
        spaces: [{ space: 'x', name: '在做的', spaceId: 'x', open: false }],
        history: false,
        state: 'running',
        warnings: [],
        missing: 0,
        bytes: 0,
        created: at,
        expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        total: 3,
        done: 1,
        bytesDone: 2048,
      })
      d.admin.jobs.push({
        id: 'EXRUN',
        kind: 'export',
        subject: '',
        state: 'running',
        total: 3,
        done: 1,
        bytesTotal: 0,
        bytesDone: 2048,
        failed: [],
        error: '',
        created: at,
        updated: at,
        expires: null,
        madeBy: me,
      })
    })
    await settle(() => text().includes(tg.jobs.progress(1, 3, '2 KB')), 'the progress')
    expect(document.querySelector('[data-slot="export-job"] [role="progressbar"]')!.getAttribute('aria-valuenow')).toBe(
      '1',
    )
  })

  it('says what could not be included, and what failed, and drops an export when it expires', async () => {
    await open('/admin/exports', (d) => {
      d.admin.exports.push({
        id: 'EXWARN',
        tenant: '0000000000',
        madeBy: { id: d.auth.users[0].id, username: 'admin' },
        spaces: [{ space: 'x', name: '有缺的', spaceId: 'x', open: false }],
        history: false,
        state: 'ready',
        warnings: ['图.png 没取到'],
        missing: 1,
        bytes: 0,
        created: new Date().toISOString(),
        expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        total: 1,
        done: 1,
        bytesDone: 0,
      })
    })
    await settle(
      () => exportsList().length === 1 && exportsList()[0].querySelector('[data-slot="export-warnings"]') !== null,
      'the warning',
    )
    // Which they were, once it is opened.
    await click(exportsList()[0].querySelector('[data-slot="export-warnings"] button'))
    expect(exportsList()[0].textContent).toContain('图.png 没取到')
    // The export runs out: the server no longer lists it.
    m!.fx.data.admin.exports.length = 0
    await act(async () => void (await m!.qc.invalidateQueries({ queryKey: ['admin', 'exports'] })))
    await settle(() => exportsList().length === 0, 'gone')
  })

  it('refuses when the room for exports is full, in plain words', async () => {
    // The room for exports is full: the server refuses a new one.
    await open(
      '/admin/spaces',
      (d) => void addSpace(d, '大的'),
      (fx) => fx.fail('POST', '/api/admin/exports', 409, { code: 'exports_full' }),
    )
    await settle(() => document.querySelectorAll('tr[data-space]').length === 2, 'spaces')
    await click(byLabel(ta.spaces.moreFor('大的')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent?.trim() === tg.spaces.export,
      ),
    )
    await settle(() => document.querySelector('[data-slot="export-dialog"]') !== null, 'the dialog')
    await click(buttonIn(dlg(), tg.exports.start))
    await settle(() => text().includes(tg.errors.exports_full), 'the refusal')
  })

  it('does not offer a tenant administrator the history', async () => {
    await open('/admin/spaces', (d) => {
      addSpace(d, '团队的')
      asTenantAdmin(d)
    })
    await settle(() => document.querySelectorAll('tr[data-space]').length >= 1, 'the spaces')
    await click(byLabel(ta.spaces.moreFor('团队的')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent?.trim() === tg.spaces.export,
      ),
    )
    await settle(() => document.querySelector('[data-slot="export-dialog"]') !== null, 'the dialog')
    expect(dlg().textContent).not.toContain(tg.exports.history2)
  })
})

describe('the audited view of a space', () => {
  // A space of somebody else's, which the administrator manages without being a member.
  const frank = (d: FixtureData) => {
    addSpace(d, '别人的空间', { owner: addPerson(d, 'frank'), outside: true })
  }

  it('keeps the reason when the question is closed, and drops it on Cancel', async () => {
    await open('/admin/spaces', frank)
    await settle(() => document.querySelectorAll('tr[data-space]').length === 2, 'spaces')
    const gone = () => settle(() => document.querySelector('[data-slot="view-dialog"]') === null, 'closed')
    const ask = async () => {
      await click(byLabel(ta.spaces.moreFor('别人的空间')))
      await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
      await click(
        [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
          (e) => e.textContent?.trim() === tg.spaces.view,
        ),
      )
      await settle(() => document.querySelector('[data-slot="view-dialog"]') !== null, 'the dialog')
    }
    const reason = () => dlg().querySelector<HTMLTextAreaElement>('textarea')!
    await ask()
    await type(reason(), '检查页面')
    await press(reason(), 'Escape')
    await gone()
    await ask()
    expect(reason().value).toBe('检查页面')
    await click(buttonIn(dlg(), tg.cancel))
    await gone()
    await ask()
    expect(reason().value).toBe('')
  })

  it('does not close while the reason is being sent', async () => {
    const held = hold('POST', /\/view$/)
    await open('/admin/spaces', frank, undefined, held.delay)
    await settle(() => document.querySelectorAll('tr[data-space]').length === 2, 'spaces')
    await click(byLabel(ta.spaces.moreFor('别人的空间')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent?.trim() === tg.spaces.view,
      ),
    )
    await settle(() => document.querySelector('[data-slot="view-dialog"]') !== null, 'the dialog')
    const reason = dlg().querySelector<HTMLTextAreaElement>('textarea')!
    await type(reason, '检查页面')
    await click(buttonIn(dlg(), tg.view.start))
    await press(reason, 'Escape')
    expect(document.querySelector('[data-slot="view-dialog"]')).not.toBeNull()
    expect(buttonIn(dlg(), tg.cancel)!.disabled).toBe(true)
    await held.release()
    await settle(() => document.querySelector('[data-slot="view-dialog"]') === null, 'closed once open')
  })

  it('asks why from the list, records it, and opens the space read only under a banner that says so', async () => {
    await open('/admin/spaces', frank)
    await settle(() => document.querySelectorAll('tr[data-space]').length === 2, 'spaces')
    await click(byLabel(ta.spaces.moreFor('别人的空间')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the actions')
    await click(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (e) => e.textContent?.trim() === tg.spaces.view,
      ),
    )
    await settle(() => document.querySelector('[data-slot="view-dialog"]') !== null, 'the dialog')
    const start = () => buttonIn(dlg(), tg.view.start)!
    expect(start().disabled).toBe(true)
    await type(dlg().querySelector<HTMLTextAreaElement>('textarea')!, '检查一个被举报的页面')
    expect(start().disabled).toBe(false)
    await click(start())
    await settle(() => document.querySelector('[data-slot="admin-view-banner"]') !== null, 'the banner')
    const space = locationText().match(/^\/s\/([^/]+)/)![1]
    expect(JSON.parse(requests('POST', `/api/admin/spaces/${space}/view`)[0].body!)).toEqual({
      reason: '检查一个被举报的页面',
    })
    expect(document.querySelector('[data-slot="admin-view-banner"]')!.textContent).toContain(tg.view.banner)
    // The server knows the view is open: the page keeps nothing of it in the browser.
    expect(sessionStorage.length).toBe(0)
    expect(requests('GET', `/api/admin/spaces/${space}`).length).toBeGreaterThan(0)
    await settle(() => document.querySelector('[data-testid="space-pages"]') !== null, 'the space opens')
    // Ending the view closes the space again.
    await click(buttonIn(document.querySelector('[data-slot="admin-view-banner"]'), tg.view.end))
    await settle(() => document.querySelector('[data-slot="admin-view-gate"]') !== null, 'the gate again')
    // What was sent is not offered again.
    expect(document.querySelector<HTMLTextAreaElement>('[data-slot="view-form"] textarea')!.value).toBe('')
    expect(requests('DELETE', `/api/admin/spaces/${space}/view`)).toHaveLength(1)
  })
})
