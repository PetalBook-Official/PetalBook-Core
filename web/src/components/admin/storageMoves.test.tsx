// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { emptySpace } from '@/api/fixtures/data/model'
import { MOVE_SECONDS, sceneOfMove } from '@/api/fixtures/data/moves'
import { pollMs } from '@/api/manage'
import { tg } from '@/i18n/manage'
import { momentText } from '@/lib/time'
import { formatBytes } from '@/lib/bytes'
import { tm } from '@/i18n/moves'
import { addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { AdminGate } from './AdminGate'
import { LocationBadge } from './manage/shared'

// A tenant's "To move" on 存储与同步: the spaces that are not where its new ones go, a move for each with its progress,
// and all of them at once through the bulk confirmation; the refusals in plain words, and the target that is not usable.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  pollMs.value = 20
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  pollMs.value = 1000
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const text = () => document.body.textContent ?? ''
const slot = (s: string) => document.querySelector<HTMLElement>(`[data-slot="${s}"]`)
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="move-row"]')]
const row = (name: string) => rows().find((r) => r.textContent?.includes(name))!
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined
const dialog = () => document.querySelector<HTMLElement>('[data-slot="bulk-dialog"]')

describe("a tenant's spaces to move", () => {
  let tenant = ''
  const space = (d: FixtureData, id: string, name: string, extra: { disabled?: boolean } = {}) => {
    const s = emptySpace({ id, name, ...extra })
    s.tenant = tenant
    d.spaces.push(s)
    return s
  }
  async function open(
    scene: (d: FixtureData) => void = () => {},
    effective: { mode: 'tenant' | 'server' | 'own'; target: string; usable: boolean } = {
      mode: 'tenant',
      target: 'tgt-acme',
      usable: true,
    },
    own = false,
  ) {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
          if (own) {
            asTenantAdmin(d)
            d.auth.users[0].tenant = { id: tenant, slug: 'acme', name: 'Acme' }
          }
          d.admin.storageEffective = effective
          space(d, '01MVSPACE1', '读书笔记')
          space(d, '01MVSPACE2', '旅行计划')
          // Already where new spaces go: not listed.
          space(d, '01MVSPACE3', '项目文档')
          d.admin.spaceModes['01MVSPACE3'] = { mode: 'tenant', target: 'tgt-acme' }
          scene(d)
        },
      },
      entries: () => [own ? '/admin/storage/pending' : `/admin/t/${tenant}/storage/pending`],
    })
    await settle(() => slot('tenant-storage-moves') !== null, 'the moves part')
  }

  it('lists the spaces that are not where new ones go, and says once where they would move', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    expect(rows().map((r) => r.getAttribute('data-space'))).toEqual(['01MVSPACE1', '01MVSPACE2'])
    expect(text()).not.toContain('项目文档')
    expect(slot('moves-effective')!.textContent).toBe(tm.list.moveTo(tm.to.tenant))
    expect(slot('moves-total')!.textContent).toBe(tm.list.left(2))
    expect(rows().some((r) => r.textContent!.includes(tm.to.tenant))).toBe(false)
    expect(text()).toContain(tc.tabs.storage.pending)
    expect(
      m!.requests.some((r) => r.url.startsWith(`/api/admin/tenants/${tenant}/storage/moves`) && r.method === 'GET'),
    ).toBe(true)
  })

  it('shows a few of many, those that failed first, and the rest in a dialog with a search', async () => {
    await open((d) => {
      for (let i = 0; i < 98; i++) {
        const id = `01MVMANY${String(i).padStart(3, '0')}`
        space(d, id, `资料 ${i + 1}`)
        sceneOfMove(d, id, i < 12 ? 'moved' : i === 60 ? 'failed' : i === 70 ? 'uploading' : 'queued', Date.now())
      }
      for (const id of ['01MVSPACE1', '01MVSPACE2']) sceneOfMove(d, id, 'queued', Date.now())
    })
    // The failed one is on the second page of the list.
    await settle(() => rows()[0]?.dataset.space === '01MVMANY060', 'the failure first')
    expect(rows()).toHaveLength(5)
    expect(rows()[1].dataset.space).toBe('01MVMANY070')
    await settle(() => slot('moves-total')!.textContent === tm.list.done(12, 100), 'the total')
    expect(slot('moves-card')!.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('12')
    await settle(() => slot('moves-view-all')?.textContent === tm.list.viewAll(88), 'the way to all')
    await click(slot('moves-view-all'))
    await settle(() => slot('moves-dialog') !== null, 'the dialog')
    const listed = () => [...slot('moves-dialog')!.querySelectorAll<HTMLElement>('[data-slot="move-row"]')]
    expect(listed()).toHaveLength(50)
    await type(slot('moves-dialog')!.querySelector<HTMLInputElement>('input')!, '资料 98')
    await settle(() => listed().length === 1, 'the one that was looked for')
    expect(listed()[0].dataset.space).toBe('01MVMANY097')
  })

  it("is the tenant's own page for its administrator", async () => {
    await open(undefined, undefined, true)
    await settle(() => rows().length === 2, 'two spaces')
    expect(rows()).toHaveLength(2)
  })

  it('says nothing is to move when every space is where new ones go', async () => {
    await open((d) => {
      d.admin.spaceModes['01MVSPACE1'] = { mode: 'tenant', target: 'tgt-acme' }
      d.admin.spaceModes['01MVSPACE2'] = { mode: 'tenant', target: 'tgt-acme' }
    })
    await settle(() => slot('moves-empty') !== null, 'the empty state')
    expect(slot('moves-empty')!.textContent).toBe(tm.empty)
    expect(slot('moves-all')).toBeNull()
  })

  it('moves a space with its steps shown, and the list loses it when the move ends', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    await click(buttonIn(row('读书笔记'), tm.move))
    await settle(() => row('读书笔记').querySelector('[role="progressbar"]') !== null, 'the progress')
    expect(m!.requests.find((r) => r.method === 'POST' && r.url === '/api/spaces/01MVSPACE1/storage/move')!.body).toBe(
      JSON.stringify({ mode: 'tenant' }),
    )
    // Half the time has gone on the mock clock.
    m!.fx.data.admin.storageMoves['01MVSPACE1'].since = Date.now() - (MOVE_SECONDS * 1000) / 2
    await settle(
      () => row('读书笔记').querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === '2',
      'step 2',
    )
    expect(row('读书笔记').dataset.state).toBe('running')
    m!.fx.data.admin.storageMoves['01MVSPACE1'].since = Date.now() - MOVE_SECONDS * 1000 - 1
    await settle(() => rows().length === 1, 'the list without the moved space')
    expect(m!.fx.data.admin.spaceModes['01MVSPACE1']).toEqual({ mode: 'tenant', target: 'tgt-acme' })
    expect(rows()[0].getAttribute('data-space')).toBe('01MVSPACE2')
  })

  it('moves them all through the bulk confirmation: the plan, the count typed, and the job', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    // One of them starts to move elsewhere meanwhile: it is listed as one that cannot move now, and the rest go.
    const d = m!.fx.data
    d.admin.jobs.push({
      id: 'JBBUSY',
      kind: 'storage.move',
      subject: '01MVSPACE2',
      state: 'running',
      total: 5,
      done: 1,
      bytesTotal: 0,
      bytesDone: 0,
      failed: [],
      error: '',
      created: '',
      updated: '',
      expires: null,
      madeBy: { id: '', username: '' },
    })
    d.admin.storageMoves['01MVSPACE2'] = { job: 'JBBUSY', space: '01MVSPACE2', to: 'tenant', since: Date.now() }
    await click(slot('moves-all'))
    await settle(() => dialog()?.querySelector('[data-slot="plan"]') !== null && dialog() !== null, 'the plan')
    const plan = dialog()!
    expect(plan.querySelectorAll('[data-slot="plan-line"]')).toHaveLength(2)
    expect(plan.textContent).toContain(tm.planLine(tm.to.server, tm.to.tenant))
    expect(plan.querySelector('[data-slot="blockers"]')!.textContent).toContain(tm.planWillNot)
    expect(plan.querySelector('[data-slot="blockers"]')!.textContent).toContain('旅行计划')
    expect(plan.querySelector('[data-slot="blockers"]')!.textContent).toContain(tm.blockers.busy)
    expect(m!.requests.find((r) => r.url === '/api/admin/confirm')!.body).toContain('"action":"move_storage"')
    expect(m!.requests.find((r) => r.url === '/api/admin/confirm')!.body).toContain('"mode":"tenant"')
    const confirm = buttonIn(plan, tg.bulk.confirm)!
    expect(confirm.disabled).toBe(true)
    await type(plan.querySelector<HTMLInputElement>('#bulk-count')!, '2')
    expect(confirm.disabled).toBe(false)
    await click(confirm)
    await settle(() => dialog()?.querySelector('[data-slot="job"][data-state="done"]') !== null, 'the job')
    // It queued the one that could move, said so and no more, and listed the other by its name.
    expect(dialog()!.textContent).toContain(tm.bulk.queuedSome(1, 1))
    expect(dialog()!.textContent).not.toContain(tg.bulk.doneSome(1, 1))
    expect(dialog()!.querySelector('[data-slot="job-failed"]')!.textContent).toContain('旅行计划')
    expect(m!.fx.data.admin.spaceModes['01MVSPACE1']).toBeUndefined()
    expect(dialog()!.querySelector('[data-slot="job-failed"]')).not.toBeNull()
    await click(buttonIn(dialog(), tg.bulk.close))
    // The list then follows each move by itself.
    await settle(() => row('读书笔记').querySelector('[data-slot="move-progress"]') !== null, 'its progress')
    expect(rows()).toHaveLength(2)
    m!.fx.data.admin.storageMoves['01MVSPACE1'].since = Date.now() - MOVE_SECONDS * 1000 - 1
    await settle(() => rows().length === 1, 'the list after the move')
    expect(m!.fx.data.admin.spaceModes['01MVSPACE1']).toEqual({ mode: 'tenant', target: 'tgt-acme' })
    expect(m!.fx.data.admin.spaceModes['01MVSPACE2']).toBeUndefined()
  })

  it('names the spaces that were moved recently before the confirmation, with when each may be moved again', async () => {
    await open((d) => {
      sceneOfMove(d, '01MVSPACE1', 'cooldown', Date.now())
    })
    await settle(() => rows().length === 2, 'two spaces')
    const at = m!.fx.call('GET', '/api/spaces/01MVSPACE1/storage/move').body.retryAt as string
    await click(slot('moves-all'))
    await settle(() => slot('blockers') !== null, 'what will not move')
    expect(slot('blockers')!.textContent).toContain(`读书笔记: ${tm.cooldownUntil(momentText(at))}`)
    expect(slot('blockers')!.textContent).not.toContain('旅行计划')
  })

  it('shows the moves that run when the page is opened, with when a waiting one goes on, and asks no more after', async () => {
    let at = ''
    await open((d) => {
      at = sceneOfMove(d, '01MVSPACE1', 'waiting', Date.now()).notBefore!
      sceneOfMove(d, '01MVSPACE2', 'failed', Date.now())
    })
    await settle(() => row('读书笔记')?.dataset.state === 'queued', 'the waiting move')
    expect(row('读书笔记').textContent).toContain(tm.list.until(momentText(at)))
    expect(buttonIn(row('读书笔记'), tm.move)).toBeUndefined()
    // The failed one says so in the app's words, and can be moved again.
    expect(row('旅行计划').querySelector('[data-slot="move-ended"]')!.textContent).toBe(tm.failures.stalled)
    expect(text()).not.toContain('raw text')
    expect(buttonIn(row('旅行计划'), tm.card.retry)).toBeDefined()
    // What needs somebody comes first.
    expect(rows()[0].dataset.space).toBe('01MVSPACE2')
    const jobs = () => m!.requests.filter((r) => r.url.startsWith('/api/admin/jobs?')).length
    m!.fx.data.admin.jobs.find((j) => j.state === 'queued')!.state = 'done'
    delete m!.fx.data.admin.storageMoves['01MVSPACE1']
    await act(async () => void (await m!.qc.invalidateQueries({ queryKey: ['admin'] })))
    await settle(() => row('读书笔记')?.dataset.state === 'done', 'the end')
    await act(() => new Promise((r) => setTimeout(r, 60)))
    const n = jobs()
    await act(() => new Promise((r) => setTimeout(r, 150)))
    expect(jobs()).toBe(n)
  })

  const lists = () => m!.requests.filter((r) => r.url.startsWith('/api/admin/jobs?'))
  it('gives a bar only to the moves that run: one that waits for its turn only says so', async () => {
    await open((d) => {
      sceneOfMove(d, '01MVSPACE1', 'queued', Date.now())
      sceneOfMove(d, '01MVSPACE2', 'uploading', Date.now())
    })
    await settle(() => row('读书笔记')?.dataset.state === 'queued', 'both moves')
    expect(row('读书笔记').querySelector('[data-slot="move-state"]')!.textContent).toBe(tm.job.inQueue)
    expect(row('读书笔记').querySelector('[role="progressbar"]')).toBeNull()
    expect(row('旅行计划').querySelector('[role="progressbar"]')).not.toBeNull()
  })

  it('offers to move all of those that are not on their way, and nothing once all are', async () => {
    await open((d) => void sceneOfMove(d, '01MVSPACE1', 'queued', Date.now()))
    await settle(() => row('读书笔记')?.dataset.state === 'queued', 'the queued move')
    await click(slot('moves-all'))
    await settle(() => slot('plan') !== null, 'the plan')
    const asked = m!.requests.filter((r) => r.method === 'POST' && r.body?.includes('move_storage')).at(-1)!
    expect(JSON.parse(asked.body!).spaces).toEqual(['01MVSPACE2'])
    await m!.unmount()
    await open((d) => {
      sceneOfMove(d, '01MVSPACE1', 'queued', Date.now())
      sceneOfMove(d, '01MVSPACE2', 'uploading', Date.now())
    })
    await settle(() => rows().filter((r) => r.dataset.state).length === 2, 'both moves')
    await settle(() => slot('moves-all') === null, 'no button')
  })

  // Moves of other spaces that ended later than those that count.
  const newer = (d: FixtureData, n: number) => {
    for (let i = 0; i < n; i++)
      Object.assign(sceneOfMove(d, '01MVSPACE3', 'running', Date.now()), { id: `JBNEWER${i}`, state: 'done' })
    delete d.admin.storageMoves['01MVSPACE3']
  }

  describe('with attachments on the server', () => {
    const SIZE = 2 * 1024 * 1024
    const apart = (d: FixtureData) =>
      void (d.spaces.find((s) => s.info.id === '01MVSPACE1')!.apart = { files: 3, bytes: SIZE })
    const sent = (url: string) =>
      m!.requests.filter((r) => r.method === 'POST' && r.url === url).map((r) => JSON.parse(r.body!))

    it('says so in a question before one space moves, and sends the word only with the answer', async () => {
      await open(apart)
      await settle(() => rows().length === 2, 'two spaces')
      await click(buttonIn(row('读书笔记'), tm.move))
      const asked = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
      await settle(() => asked() !== null, 'the question')
      expect(asked()!.textContent).toContain(tm.stay.move(tm.to.tenant, 3, formatBytes(SIZE)))
      const url = '/api/spaces/01MVSPACE1/storage/move'
      expect(sent(url)).toEqual([{ mode: 'tenant' }])
      await click(buttonIn(asked(), tm.stay.moveConfirm))
      await settle(() => sent(url).length === 2, 'the confirmed request')
      expect(sent(url)[1]).toEqual({ mode: 'tenant', attachments: 'stay' })
    })

    it('does not say of attachments that move along that they stay', async () => {
      await open((d) => {
        d.spaces.find((s) => s.info.id === '01MVSPACE1')!.apart = { files: 3, bytes: SIZE, attachments: 'move' }
        d.spaces.find((s) => s.info.id === '01MVSPACE2')!.apart = { files: 1, bytes: 1024 }
      })
      await settle(() => rows().length === 2, 'two spaces')
      await click(buttonIn(slot('moves-card'), tm.moveAll))
      await settle(() => dialog()?.querySelector('#bulk-count') != null, 'the plan')
      const lines = [...dialog()!.querySelectorAll('[data-slot="plan-line"]')].map((l) => l.textContent)
      expect(lines[0]).toContain(tm.stay.planLineMove(3, formatBytes(SIZE)))
      expect(lines[0]).not.toContain(tm.stay.planLine(3, formatBytes(SIZE)))
      expect(lines[1]).toContain(tm.stay.planLine(1, formatBytes(1024)))
      expect(dialog()!.querySelector('[data-slot="attachments-stay"]')!.textContent).toBe(
        tm.stay.bulk(1, 1, formatBytes(1024)),
      )
    })

    it('asks for no word when all of them move along', async () => {
      await open(
        (d) =>
          void (d.spaces.find((s) => s.info.id === '01MVSPACE1')!.apart = {
            files: 3,
            bytes: SIZE,
            attachments: 'move',
          }),
      )
      await settle(() => rows().length === 2, 'two spaces')
      await click(buttonIn(slot('moves-card'), tm.moveAll))
      await settle(() => dialog()?.querySelector('#bulk-count') != null, 'the plan')
      expect(dialog()!.querySelector('[data-slot="attachments-stay"]')).toBeNull()
      await type(dialog()!.querySelector<HTMLInputElement>('#bulk-count')!, '2')
      await click(buttonIn(dialog(), tg.bulk.confirm))
      await settle(() => sent('/api/admin/bulk').length === 1, 'the bulk action')
      expect(sent('/api/admin/confirm')).toHaveLength(1)
    })

    it('says so in the plan of many, and confirms that plan with the word', async () => {
      await open(apart)
      await settle(() => rows().length === 2, 'two spaces')
      await click(buttonIn(slot('moves-card'), tm.moveAll))
      await settle(() => dialog()?.querySelector('#bulk-count') != null, 'the plan')
      expect(dialog()!.textContent).toContain(tm.stay.planLine(3, formatBytes(SIZE)))
      expect(dialog()!.querySelector('[data-slot="attachments-stay"]')!.textContent).toBe(
        tm.stay.bulk(1, 3, formatBytes(SIZE)),
      )
      expect(sent('/api/admin/confirm')).toHaveLength(1)
      expect(sent('/api/admin/confirm')[0]).not.toHaveProperty('attachments')
      await type(dialog()!.querySelector<HTMLInputElement>('#bulk-count')!, '2')
      await click(buttonIn(dialog(), tm.stay.moveConfirm))
      await settle(() => sent('/api/admin/bulk').length === 1, 'the bulk action')
      expect(sent('/api/admin/confirm')[1]).toMatchObject({ action: 'move_storage', attachments: 'stay' })
      await settle(() => dialog()?.querySelector('[data-slot="job"][data-state="done"]') != null, 'the job')
      expect(dialog()!.querySelector('[data-slot="job-failed"]')).toBeNull()
    })
  })

  it('follows the moves of a bulk action whose dialog was closed while it queued them', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    const bulk = {
      ...sceneOfMove(m!.fx.data, 'other', 'running', Date.now()),
      id: 'JBBULK',
      kind: 'bulk',
      action: 'move_storage',
      total: 2,
      done: 0,
    }
    m!.fx.data.admin.jobs.pop()
    delete m!.fx.data.admin.storageMoves['other']
    await click(slot('moves-all'))
    await settle(() => dialog()?.querySelector('#bulk-count') != null, 'the plan')
    await type(dialog()!.querySelector<HTMLInputElement>('#bulk-count')!, '2')
    m!.fx.reply('POST', '/api/admin/bulk', { job: bulk }, { status: 202 })
    m!.fx.reply('GET', '/api/admin/jobs/JBBULK', { job: bulk }, { times: 10_000 })
    await click(buttonIn(dialog(), tg.bulk.confirm))
    await settle(() => dialog()?.querySelector('[data-slot="job"][data-state="running"]') != null, 'the bulk job')
    await click([...dialog()!.querySelectorAll('button')].at(-1))
    await settle(() => dialog() === null, 'the dialog gone')
    await act(() => new Promise((r) => setTimeout(r, 60)))
    for (const id of ['01MVSPACE1', '01MVSPACE2']) sceneOfMove(m!.fx.data, id, 'running', Date.now())
    await settle(() => document.querySelectorAll('[data-slot="move-progress"]').length === 2, 'both moves')
    // Once the bulk job and the moves have ended, nothing is asked any more.
    m!.fx.reply('GET', '/api/admin/jobs/JBBULK', { job: { ...bulk, state: 'done', done: 2 } }, { times: 10_000 })
    for (const j of m!.fx.data.admin.jobs) if (j.kind === 'storage.move') Object.assign(j, { state: 'failed' })
    m!.fx.data.admin.storageMoves = {}
    await settle(() => slot('move-progress') === null, 'the end')
    await act(() => new Promise((r) => setTimeout(r, 100)))
    const n = m!.requests.length
    await act(() => new Promise((r) => setTimeout(r, 150)))
    expect(m!.requests.length).toBe(n)
  })

  it('follows the moves of a bulk action whose dialog was closed while it was being started', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    const bulk = {
      ...sceneOfMove(m!.fx.data, 'other', 'running', Date.now()),
      id: 'JBBULK',
      kind: 'bulk',
      action: 'move_storage',
      total: 2,
      done: 0,
    }
    m!.fx.data.admin.jobs.pop()
    delete m!.fx.data.admin.storageMoves['other']
    await click(slot('moves-all'))
    await settle(() => dialog()?.querySelector('#bulk-count') != null, 'the plan')
    await type(dialog()!.querySelector<HTMLInputElement>('#bulk-count')!, '2')
    m!.fx.reply('POST', '/api/admin/bulk', { job: bulk }, { status: 202 })
    m!.fx.reply('GET', '/api/admin/jobs/JBBULK', { job: bulk }, { times: 10_000 })
    const real = globalThis.fetch
    globalThis.fetch = async (...args) => {
      const r = await real(...args)
      if (String(args[0]).endsWith('/api/admin/bulk')) await new Promise((ok) => setTimeout(ok, 200))
      return r
    }
    try {
      await click(buttonIn(dialog(), tg.bulk.confirm))
      await click(buttonIn(dialog(), tg.cancel))
      await settle(() => dialog() === null, 'the dialog gone')
      await act(() => new Promise((r) => setTimeout(r, 300)))
      for (const id of ['01MVSPACE1', '01MVSPACE2']) sceneOfMove(m!.fx.data, id, 'running', Date.now())
      await settle(() => document.querySelectorAll('[data-slot="move-progress"]').length === 2, 'both moves')
    } finally {
      globalThis.fetch = real
    }
  })

  it('shows a waiting and a failed move behind many newer ones', async () => {
    await open((d) => {
      sceneOfMove(d, '01MVSPACE1', 'waiting', Date.now())
      sceneOfMove(d, '01MVSPACE2', 'failed', Date.now())
      newer(d, 55)
    })
    await settle(() => row('读书笔记')?.dataset.state === 'queued', 'the waiting move')
    expect(buttonIn(row('读书笔记'), tm.move)).toBeUndefined()
    await settle(() => row('旅行计划').querySelector('[data-slot="move-ended"]') !== null, 'the failed move')
  })

  it('reads at most five pages of ended moves, and no further than it must', async () => {
    await open((d) => newer(d, 320))
    await settle(() => rows().length === 2, 'two spaces')
    const ended = () => lists().filter((r) => !r.url.includes('state=')).length
    await settle(() => ended() === 5, 'five pages')
    await act(() => new Promise((r) => setTimeout(r, 100)))
    expect(ended()).toBe(5)
    await m!.unmount()
    await open((d) => {
      newer(d, 60)
      sceneOfMove(d, '01MVSPACE1', 'failed', Date.now())
      sceneOfMove(d, '01MVSPACE2', 'failed', Date.now())
    })
    await settle(() => document.querySelectorAll('[data-slot="move-ended"]').length === 2, 'both failures')
    expect(ended()).toBe(1)
  })

  it('follows a move started elsewhere after its own was refused for it', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    await act(() => new Promise((r) => setTimeout(r, 60)))
    sceneOfMove(m!.fx.data, '01MVSPACE1', 'running', Date.now())
    await click(buttonIn(row('读书笔记'), tm.move))
    await settle(() => row('读书笔记').querySelector('[data-slot="move-progress"]') !== null, 'the move')
    expect(row('读书笔记').querySelector('[data-slot="move-error"]')).toBeNull()
  })

  it('says the target is not usable yet, lists nothing and offers no move', async () => {
    await open(undefined, { mode: 'tenant', target: '', usable: false })
    await settle(() => slot('moves-unusable') !== null, 'the note')
    expect(slot('moves-unusable')!.textContent).toContain(tm.unusable)
    expect(rows()).toHaveLength(0)
    expect(slot('moves-all')).toBeNull()
  })

  it('leaves a move to a remote of their own to the space owners', async () => {
    await open(undefined, { mode: 'own', target: '', usable: true })
    await settle(() => rows().length === 3, 'every space')
    expect(text().split(tm.ownByOwner)).toHaveLength(2)
    expect(buttonIn(row('读书笔记'), tm.move)).toBeUndefined()
    expect(slot('moves-all')).toBeNull()
  })

  it('does not offer a move for a disabled space, and moves the others', async () => {
    await open((d) => {
      d.spaces.find((s) => s.info.id === '01MVSPACE2')!.info.disabled = true
    })
    await settle(() => rows().length === 2, 'two spaces')
    expect(buttonIn(row('旅行计划'), tm.move)).toBeUndefined()
    expect(row('旅行计划').textContent).toContain(tm.disabledSpace)
    expect(buttonIn(row('读书笔记'), tm.move)).toBeDefined()
  })

  const refusals: [string, number, Record<string, unknown>, string][] = [
    ['no_storage_target', 409, { message: 'x' }, tm.errors.no_storage_target],
    ['setting_restricted', 409, { message: 'x' }, tm.errors.setting_restricted],
    ['space_full', 507, { message: 'x' }, tm.errors.space_full],
    ['quota_exceeded', 409, { message: 'x', quota: 'bytes' }, tm.errors.quota_exceeded],
    [
      'busy',
      409,
      { message: 'another job is changing where the space’s files are kept' },
      tm.errors.busy('another job is changing where the space’s files are kept'),
    ],
    [
      'conflict',
      409,
      { message: 'it is stored on the server already' },
      tm.errors.conflict('it is stored on the server already'),
    ],
    ['forbidden', 403, { message: 'x' }, tm.errors.forbidden],
    ['not_found', 404, { message: 'x' }, tm.errors.not_found],
  ]
  for (const [code, status, extra, words] of refusals)
    it(`says ${code} in plain words, with the reason where there is one`, async () => {
      await open()
      await settle(() => rows().length === 2, 'two spaces')
      m!.fx.fail('POST', '/api/spaces/:id/storage/move', status, { code, ...extra })
      await click(buttonIn(row('读书笔记'), tm.move))
      await settle(() => row('读书笔记').querySelector('[data-slot="move-error"]') !== null, 'the refusal')
      expect(row('读书笔记').querySelector('[data-slot="move-error"]')!.textContent).toBe(words)
      // The button is there again for another try.
      expect(buttonIn(row('读书笔记'), tm.card.retry)).toBeDefined()
    })

  it('moves a space the real way once more after a refusal', async () => {
    await open()
    await settle(() => rows().length === 2, 'two spaces')
    m!.fx.fail('POST', '/api/spaces/:id/storage/move', 409, { code: 'busy', message: 'later' }, { times: 1 })
    await click(buttonIn(row('读书笔记'), tm.move))
    await settle(() => row('读书笔记').querySelector('[data-slot="move-error"]') !== null, 'the refusal')
    await click(buttonIn(row('读书笔记'), tm.card.retry))
    await settle(() => row('读书笔记').querySelector('[data-slot="move-error"]') === null, 'the error gone')
    await act(async () => {})
    expect(m!.fx.data.admin.storageMoves['01MVSPACE1']).toBeDefined()
  })
})

describe('the mode in the list of spaces', () => {
  it("names the target of a space at the organization's storage, and nothing for the others", async () => {
    m = await mount(
      <>
        <LocationBadge location="tenant" counted={false} mode="tenant" target="tgt-acme" />
        <LocationBadge location="server" counted mode="server" target="" />
      </>,
      { fixtures: true },
    )
    const badges = [...document.querySelectorAll<HTMLElement>('[data-slot="space-location"]')]
    expect(badges.map((b) => b.getAttribute('data-mode'))).toEqual(['tenant', 'server'])
    expect(badges[0].querySelector('[data-slot="space-target"]')!.textContent).toBe('tgt-acme')
    expect(badges[1].querySelector('[data-slot="space-target"]')).toBeNull()
  })
})

describe('the mode in the console items', () => {
  it('has mode and target on every space and follows a move', async () => {
    m = await mount(<div />, {
      fixtures: {
        mode: 'accounts',
        data: (d) => void (d.admin.storageEffective = { mode: 'tenant', target: 'tgt-acme', usable: true }),
      },
    })
    const items = () =>
      m!.fx.call('GET', '/api/admin/spaces').body.items as { id: string; storage: { mode: string; target: string } }[]
    expect(items().every((s) => s.storage.mode === 'server' && s.storage.target === '')).toBe(true)
    const id = items()[0].id
    expect(m.fx.call('POST', `/api/spaces/${id}/storage/move`, { mode: 'tenant' }).status).toBe(202)
    // A second one while it runs is busy; one to its own mode is a conflict.
    expect(m.fx.call('POST', `/api/spaces/${id}/storage/move`, { mode: 'tenant' }).body.error).toBe('busy')
    m.fx.data.admin.storageMoves[id].since = Date.now() - MOVE_SECONDS * 1000 - 1
    expect(items().find((s) => s.id === id)!.storage).toMatchObject({ mode: 'tenant', target: 'tgt-acme' })
    expect(m.fx.call('POST', `/api/spaces/${id}/storage/move`, { mode: 'tenant' }).body.error).toBe('conflict')
    const own = m.fx.call('POST', `/api/spaces/${id}/storage/move`, { mode: 'own' })
    expect(own.status).toBe(409)
  })
})
