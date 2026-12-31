// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { pollMs } from '@/api/manage'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { ExportDetail, ExportRec } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tg } from '@/i18n/manage'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { asTenantAdmin } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// What an export being made tells whom (docs/api.md, "Exports"): its state to everyone who sees it; its progress and how
// it goes to a site administrator alone. The page uses the row's own fields and follows no job for it.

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
    </Routes>
  </SidebarProvider>
)
const exportsList = () => [...document.querySelectorAll<HTMLElement>('[data-slot="export-list"] [data-export]')]

async function open(path: string, scene: (d: FixtureData) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void scene(d) },
    entries: () => [path],
  })
}

const MIN = 60_000
const rec = (d: FixtureData, over: Partial<ExportRec>): ExportRec => ({
  id: 'EXA',
  tenant: '0000000000',
  madeBy: { id: d.auth.users[0].id, username: 'admin' },
  spaces: [{ space: 'x', name: '做着的', spaceId: 'x', open: false }],
  history: false,
  state: 'running',
  warnings: [],
  missing: 0,
  bytes: 0,
  expires: '',
  created: new Date(Date.now() - 20 * MIN).toISOString(),
  total: 4,
  done: 1,
  bytesDone: 2048,
  ...over,
})
const detail = (over: Partial<ExportDetail> = {}): ExportDetail => ({
  started: new Date(Date.now() - 18 * MIN).toISOString(),
  progressed: new Date(Date.now() - 12 * MIN).toISOString(),
  attempt: 2,
  paused: '',
  ...over,
})
const rowOf = (id: string) => exportsList().find((r) => r.getAttribute('data-export') === id)!

describe('the progress of an export', () => {
  it("is a site administrator's: the bar, and a line of how it goes, with the words of each field", async () => {
    await open('/admin/exports', (d) => {
      d.admin.exports.push(rec(d, { detail: detail() }))
      d.admin.exports.push(
        rec(d, {
          id: 'EXQ',
          state: 'queued',
          total: 0,
          done: 0,
          bytesDone: 0,
          detail: detail({ started: '', progressed: '', attempt: 0, waiting: { ahead: 2, paused: '' } }),
        }),
      )
      d.admin.exports.push(
        rec(d, {
          id: 'EXP',
          state: 'queued',
          total: 0,
          done: 0,
          bytesDone: 0,
          detail: detail({ started: '', progressed: '', attempt: 0, waiting: { ahead: 0, paused: 'disk' } }),
        }),
      )
      d.admin.exports.push(
        rec(d, {
          id: 'EXW',
          state: 'queued',
          total: 0,
          done: 0,
          bytesDone: 0,
          detail: detail({ started: '', progressed: '', attempt: 0, waiting: { ahead: 0, paused: '' } }),
        }),
      )
      d.admin.exports.push(
        rec(d, { id: 'EXL', detail: detail({ progressed: new Date().toISOString(), attempt: 1, paused: 'load' }) }),
      )
    })
    await settle(() => exportsList().length === 5, 'the list')
    // Nothing ahead and nothing paused is not "next": other jobs may hold the lane.
    const idle = rowOf('EXW').querySelector('[data-slot="export-detail"]')!.textContent!
    expect(idle).toContain(tg.exports.detail.ahead(0))
    expect(idle).not.toMatch(/next in line|下一个/i)
    const run = rowOf('EXA')
    expect(run.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('1')
    const line = run.querySelector('[data-slot="export-detail"]')!.textContent!
    expect(line).toContain(tg.exports.detail.noProgress(12))
    expect(line).toContain(tg.exports.detail.attempt(2))
    expect(line).toContain(tg.exports.detail.started('').slice(0, 2))
    expect(run.textContent).toContain(tg.jobs.progress(1, 4, '2 KB').split(' ')[0])
    expect(rowOf('EXQ').querySelector('[data-slot="export-detail"]')!.textContent).toContain(tg.exports.detail.ahead(2))
    expect(rowOf('EXP').querySelector('[data-slot="export-detail"]')!.textContent).toContain(
      tg.exports.detail.pausedDisk,
    )
    const slowed = rowOf('EXL').querySelector('[data-slot="export-detail"]')!.textContent!
    expect(slowed).toContain(tg.exports.detail.pausedLoad)
    expect(slowed).not.toContain(tg.exports.detail.noProgress(0).replace('0', ''))
    // The row carries what the list read: no request of a job is made for it.
    expect(m!.requests.filter((r) => r.url.includes('/api/admin/jobs'))).toEqual([])
  })

  it("is not a tenant administrator's: the state alone, no bar, no counts, and no job is followed", async () => {
    await open('/admin/exports', (d) => {
      asTenantAdmin(d)
      // As the server sends it to them: the counts are 0 and there is no detail.
      d.admin.exports.push(rec(d, { total: 4, done: 1, bytesDone: 2048 }))
      d.admin.exports.push(rec(d, { id: 'EXQ', state: 'queued' }))
    })
    await settle(() => exportsList().length === 2, 'the list')
    for (const r of exportsList()) {
      expect(r.querySelector('[role="progressbar"]')).toBeNull()
      expect(r.querySelector('[data-slot="export-detail"]')).toBeNull()
      expect(r.textContent).not.toContain('2 KB')
    }
    expect(rowOf('EXA').textContent).toContain(tg.exports.state.running)
    expect(rowOf('EXQ').textContent).toContain(tg.exports.state.queued)
    expect(m!.requests.filter((r) => r.url.includes('/api/admin/jobs'))).toEqual([])
  })

  it('is told to a tenant administrator by the fixture as the server does: counts zero, no detail', async () => {
    await open('/admin/exports', (d) => {
      asTenantAdmin(d)
      d.admin.exports.push(rec(d, { detail: detail() }))
    })
    await settle(() => exportsList().length === 1, 'the list')
    const got = (await (await fetch('/api/admin/exports')).json()) as { items: ExportRec[] }
    expect(got.items[0]).toMatchObject({ state: 'running', total: 0, done: 0, bytesDone: 0 })
    expect(got.items[0].detail).toBeUndefined()
  })

  it('keeps the list read while one is queued or running, for either kind of administrator', async () => {
    let data: FixtureData | undefined
    await open('/admin/exports', (d) => {
      data = d
      asTenantAdmin(d)
      d.admin.exports.push(rec(d, { state: 'queued' }))
    })
    await settle(() => rowOf('EXA')?.getAttribute('data-state') === 'queued', 'queued')
    Object.assign(data!.admin.exports[0], {
      state: 'ready',
      bytes: 4096,
      expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    })
    await settle(() => rowOf('EXA')?.getAttribute('data-state') === 'ready', 'ready')
  })
})
