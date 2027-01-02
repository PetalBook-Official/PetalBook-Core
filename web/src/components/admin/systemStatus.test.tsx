// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { keys } from '@/api/hooks'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { Job, PeriodicWork, ServerWork, WorkQueue } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tss } from '@/i18n/systemStatus'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { spanText } from './SystemWork'

// The system's status: what needs a look, the queues, the server's own work, and the tab of the background jobs.

beforeAll(() => installDomShims())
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
const open = async (path: string, scene: (d: FixtureData) => void = () => {}) => {
  m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts', data: (d) => void scene(d) }, entries: [path] })
}
const $ = (sel: string) => document.querySelector<HTMLElement>(sel)
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]

const queue = (key: string, over: Partial<WorkQueue> = {}) =>
  ({ key, running: 0, waiting: 0, later: 0, waitSeconds: null, failed: 0, failedHours: 24, ...over }) as WorkQueue
const piece = (key: string, over: Partial<PeriodicWork> = {}): PeriodicWork => ({
  key,
  everySeconds: 3600,
  state: 'ok',
  startedAt: '2026-12-28T10:00:00Z',
  tookMs: 1200,
  error: '',
  nextAt: '2099-01-01T00:00:00Z',
  late: false,
  ...over,
})
const job = (d: FixtureData, id: string, over: Partial<Job>): Job => ({
  id,
  kind: 'bulk',
  subject: '',
  state: 'done',
  total: 3,
  done: 3,
  bytesTotal: 0,
  bytesDone: 0,
  failed: [],
  error: '',
  created: '2026-12-28T10:00:00Z',
  updated: '2026-12-28T10:00:00Z',
  expires: null,
  madeBy: { id: d.auth.users[0].id, username: 'admin' },
  ...over,
})
const work = (d: FixtureData, w: Partial<ServerWork>) => (d.admin.work = w)

describe('the status', () => {
  it('says what it checked when nothing needs a look', async () => {
    await open('/admin/status')
    await settle(() => $('[data-slot="work-quiet"]') !== null, 'the quiet line')
    expect($('[data-slot="work-quiet"]')!.textContent).toContain(tss.attention.nothing)
    expect($('[data-slot="work-checked"]')!.textContent).toContain(tss.attention.kinds.queueSlow)
    expect(all('[data-slot="work-queues"] [data-row]')).toHaveLength(8)
  })

  it('names what needs a look, with the reason and the way to it', async () => {
    await open('/admin/status', (d) =>
      work(d, {
        attention: {
          checked: ['queueSlow', 'workFailed', 'jobsFailed'],
          items: [
            { kind: 'queueSlow', key: 'exports' },
            { kind: 'workFailed', key: 'tokens' },
            { kind: 'jobsFailed', count: 4 },
            { kind: 'mailFailing', count: 2 },
          ],
        },
        queues: [queue('exports', { waiting: 3, later: 1, waitSeconds: 7 * 3600, behind: 'changes' }), queue('future')],
        periodic: [piece('tokens', { state: 'failed', error: 'disk I/O error' }), piece('new.work')],
      }),
    )
    await settle(() => $('[data-slot="work-items"]') !== null, 'the items')
    const rows = all('[data-slot="work-items"] > li')
    // What is broken now comes first.
    expect(rows.map((r) => r.dataset.kind)).toEqual(['mailFailing', 'queueSlow', 'workFailed', 'jobsFailed'])
    expect(rows[1].textContent).toContain(tss.attention.waited(tss.span.hours(7)))
    expect(rows[2].textContent).toContain('disk I/O error')
    expect(rows[3].querySelector('a')!.getAttribute('href')).toBe('/admin/status/jobs?state=trouble')
    const q = $('[data-row="exports"]')!
    expect(q.textContent).toContain(tss.queues.behind(tss.queues.names.changes))
    expect(q.textContent).toContain(tss.queues.later(1))
    expect(q.querySelector('[data-col="wait"] [data-tone]')!.getAttribute('data-tone')).toBe('warning')
    // What a later server adds shows under its key.
    expect($('[data-row="future"]')!.textContent).toContain('future')
    expect($('[data-row="new.work"]')!.textContent).toContain('new.work')
  })

  it('keeps what it read last when the server stops answering, and says that it is old', async () => {
    await open('/admin/status')
    await settle(() => $('[data-slot="work-quiet"]') !== null, 'the quiet line')
    m!.fx.fail('GET', '/api/admin/status/work', 500, { code: 'internal' })
    await m!.qc.refetchQueries({ queryKey: keys.serverWork })
    const old = tss.stale('').trim().slice(0, 6)
    await settle(() => $('[data-slot="system-status"]')!.textContent!.includes(old), 'the notice')
    expect($('[data-slot="work-queues"]')).not.toBeNull()
  })

  it('says of work that has not run that it has not', async () => {
    await open('/admin/status', (d) =>
      work(d, { periodic: [piece('usage', { state: 'never', startedAt: null, tookMs: null })] }),
    )
    await settle(() => $('[data-row="usage"]') !== null, 'the row')
    expect($('[data-row="usage"] [data-col="result"]')!.textContent).toContain(tss.work.states.never)
  })

  it('a wait is said in one unit', () => {
    expect([0.4, 59, 60, 3599, 7200, 200_000].map(spanText)).toEqual([
      tss.span.under,
      tss.span.seconds(59),
      tss.span.minutes(1),
      tss.span.minutes(59),
      tss.span.hours(2),
      tss.span.days(2),
    ])
  })
})

describe('the background jobs', () => {
  const scene = (d: FixtureData) => {
    d.admin.jobs.push(
      job(d, 'J1', { state: 'failed', error: 'the disk is full' }),
      job(d, 'J2', { failed: [{ id: '01SPACE', error: 'no such space' }] }),
      job(d, 'J3', { kind: 'export' }),
      job(d, 'J4', { kind: 'storage.move', subjectName: '很长的名字'.repeat(20), state: 'running', done: 1 }),
    )
  }
  const shown = () => all('[data-job]').map((r) => r.dataset.job)

  it('lists them, newest first, and filters by the address', async () => {
    await open('/admin/status/jobs', scene)
    await settle(() => shown().length === 4, 'the jobs')
    expect(shown()).toEqual(['J4', 'J3', 'J2', 'J1'])
    await m!.unmount()
    await open('/admin/status/jobs?state=trouble', scene)
    await settle(() => shown().length === 2, 'the failed ones')
    expect(shown()).toEqual(['J2', 'J1'])
  })

  it('a job opens to say why it failed', async () => {
    await open('/admin/status/jobs?state=trouble', scene)
    await settle(() => shown().length === 2, 'the jobs')
    click($('[data-job="J1"] button'))
    await settle(() => $('[data-slot="job-why"]') !== null, 'the reason')
    expect($('[data-slot="job-why"]')!.textContent).toContain('the disk is full')
  })
})
