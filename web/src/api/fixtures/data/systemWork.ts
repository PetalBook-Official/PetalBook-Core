import type { Job, JobKind, PeriodicWork, WorkQueue, WorkQueueKey } from '../../types.ts'
import type { FixtureData } from './model.ts'

// The system's status with something in every place: a queue that waits too long, work that failed, and `jobs` background
// jobs of every kind and state, some with very long names. For looking at the page (MOCK_WORK in dev/mock.ts).

const LONG = '二〇二六年度跨部门协作与知识沉淀项目资料归档空间（含历史版本与全部附件，请勿删除）'
const KINDS: JobKind[] = [
  'bulk',
  'export',
  'storage.move',
  'remote.connect',
  'recycle.purge',
  'tenant.move',
  'recycle.move',
]

export function seedWork(d: FixtureData, now: number, jobs: number) {
  const at = (ms: number) => new Date(now + ms).toISOString().replace(/\.\d+Z$/, 'Z')
  const min = 60_000
  const queue = (key: WorkQueueKey, over: Partial<WorkQueue>): WorkQueue => ({
    key,
    running: 0,
    waiting: 0,
    later: 0,
    waitSeconds: null,
    failed: 0,
    failedHours: key === 'mail' ? 1 : 24,
    ...over,
  })
  const work = (key: string, everySeconds: number, agoMin: number, over: Partial<PeriodicWork> = {}): PeriodicWork => ({
    key,
    everySeconds,
    state: 'ok',
    startedAt: at(-agoMin * min),
    tookMs: 40,
    error: '',
    nextAt: everySeconds ? at(everySeconds * 1000 - agoMin * min) : null,
    late: false,
    ...over,
  })
  d.admin.work = {
    attention: {
      checked: [
        'restoreHeld',
        'storageCritical',
        'mailFailing',
        'queueSlow',
        'workFailed',
        'workLate',
        'serverJobsFailed',
        'jobsFailed',
      ],
      items: [
        { kind: 'mailFailing', count: 6, at: at(-4 * min), message: 'dial tcp: connection refused' },
        { kind: 'queueSlow', key: 'exports' },
        { kind: 'workFailed', key: 'recycle', at: at(-12 * min) },
        { kind: 'jobsFailed', count: 9 },
      ],
    },
    queues: [
      queue('mail', { running: 1, waiting: 8, later: 6, waitSeconds: 14, failed: 6 }),
      queue('connect', { running: 2 }),
      queue('changes', { running: 2, waiting: 340, waitSeconds: 1500, failed: 7 }),
      queue('exports', { waiting: 4, waitSeconds: 7 * 3600, behind: 'changes', failed: 2 }),
      queue('recycle', {}),
      queue('other', { running: 1 }),
      { key: 'restores', running: 1, waiting: 2, later: 0, waitSeconds: null, failed: null },
      { key: 'indexes', running: 0, waiting: 0, later: 0, waitSeconds: null, failed: null },
    ],
    periodic: [
      work('recycle', 3600, 12, {
        state: 'failed',
        tookMs: 1800,
        error: 'could not purge the recycle bin: open data/recycle/01JDJB: input/output error',
      }),
      work('sizes', 60, 0, { state: 'running' }),
      work('usage', 86_400, 700, { tookMs: 64_000 }),
      work('pressure', 60, 0),
      work('remoteHosts', 3600, 12, { tookMs: 2400 }),
      work('sessions', 3600, 12),
      work('samlMetadata', 86_400, 0, { state: 'never', startedAt: null, tookMs: null }),
      work('tokens', 3600, 12),
      work('grants', 3600, 12),
      work('accountDeletions', 3600, 12),
      work('domains', 0, 50, { nextAt: at(20 * min), tookMs: 230 }),
      work('links', 0, 3, { nextAt: at(47 * min) }),
      work('reminders', 0, 3),
      work('autoClean', 86_400, 300, { tookMs: 9000 }),
      work('addresses', 604_800, 3000, { tookMs: null }),
    ],
    memory: { used: 412 * 1024 ** 2, budget: 1024 ** 3 },
  }
  const me = d.auth.users[0]
  for (let i = jobs - 1; i >= 0; i--) {
    const kind = KINDS[i % KINDS.length]
    const of = kind === 'storage.move' || kind === 'remote.connect'
    const state: Job['state'] = i < 3 ? 'running' : i < 9 ? 'queued' : i % 11 === 0 ? 'failed' : 'done'
    d.admin.jobs.push({
      id: `01JWORK${String(i).padStart(5, '0')}`,
      kind,
      subject: '',
      state,
      total: 120,
      done: state === 'done' ? 120 : state === 'queued' ? 0 : 47,
      bytesTotal: 0,
      bytesDone: 0,
      failed: state === 'done' && i % 13 === 0 ? [{ id: '01HZX3V4T8', error: 'the space is in use' }] : [],
      error: state === 'failed' ? 'write data/exports/01JWORK.zip: no space left on device' : '',
      created: at(-i * 37 * min),
      updated: at(-i * 37 * min),
      expires: null,
      madeBy: { id: me.id, username: me.username },
      ...(of ? { subjectName: i % 3 === 0 ? LONG : '产品手册' } : {}),
      tenant:
        i % 4 === 0
          ? { id: 'acme', name: 'Acme 国际贸易与供应链管理（上海）有限公司' }
          : { id: 'nw', name: 'Northwind' },
    })
  }
}
