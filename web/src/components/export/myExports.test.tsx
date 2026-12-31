// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { exportPollMs } from '@/api/myExports'
import type { MyExport } from '@/api/types'
import { AppPages } from '@/components/layout/AppPages'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { formatBytes } from '@/lib/bytes'
import { apiErrorText } from '@/i18n/apiErrors'
import { t } from '@/i18n'
import { tmx } from '@/i18n/myExports'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { expectTapArea } from '@/testing/touch'

// My exports, in the settings' Import & export: the exports made in the background, with their state, size and expiry,
// to download or delete.

beforeAll(() => {
  installDomShims()
  exportPollMs.value = 20
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
const made = (state: MyExport['state'], over: Partial<MyExport> = {}): MyExport => ({
  id: `E-${state}`,
  state,
  kind: 'space',
  space: { id: 'default', name: 'Notes', open: true },
  folder: '',
  format: 'md',
  bytes: 18423,
  created: iso(Date.now() - DAY),
  finished: state === 'queued' || state === 'running' ? undefined : iso(Date.now() - DAY + 60_000),
  expires: iso(Date.now() + 3 * DAY - 3_600_000),
  error: '',
  warnings: [],
  missing: 0,
  ...over,
})

const page = (
  <SidebarProvider>
    <Toaster />
    <Routes>
      <Route
        path="*"
        element={<AppPages routes={[{ path: '*', element: <div>elsewhere</div> }]} dialog={<SettingsRoute />} />}
      />
    </Routes>
  </SidebarProvider>
)

async function boot(rows: MyExport[], scene?: (d: FixtureData) => void, mode: 'accounts' | 'single' = 'accounts') {
  m = await mount(page, {
    entries: ['/settings/data'],
    signIn: mode === 'accounts',
    fixtures: {
      mode,
      data: (d) => {
        for (const r of rows) d.myExports.push({ ...r, owner: d.auth.users[0]!.id })
        scene?.(d)
      },
    },
  })
  if (mode === 'accounts')
    await settle(
      () => document.querySelector('[data-export], [data-slot="exports-empty"], [role="alert"]') !== null,
      'the list',
    )
}
const rowEls = () => [...document.querySelectorAll<HTMLElement>('[data-export]')]
const row = (id: string) => document.querySelector<HTMLElement>(`[data-export="${id}"]`)!
const inRow = (id: string, label: string) =>
  [...row(id).querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent?.trim() === label)
const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const alertButton = (label: string) =>
  [...alert()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === label)!
const deletes = () => m!.requests.filter((r) => r.method === 'DELETE')
const lists = () => m!.requests.filter((r) => r.method === 'GET' && r.url === '/api/exports').length

describe('what the page shows', () => {
  it('lists each export with its space, format, state, size and expiry, newest first', async () => {
    await boot([
      made('ready', { id: 'E-old', created: iso(Date.now() - 5 * DAY) }),
      made('queued', { id: 'E-new', folder: '工作/随笔', format: 'site', bytes: 0 }),
    ])
    expect(rowEls().map((r) => r.dataset.export)).toEqual(['E-new', 'E-old'])
    const ready = row('E-old')
    expect(ready.dataset.state).toBe('ready')
    expect(ready.textContent).toContain(tmx.state.ready)
    expect(ready.textContent).toContain(tmx.format.md)
    expect(ready.textContent).toContain(tmx.wholeSpace)
    expect(ready.textContent).toContain(formatBytes(18423))
    expect(ready.textContent).toContain(tmx.expires(3))
    const queued = row('E-new')
    expect(queued.textContent).toContain(tmx.state.queued)
    expect(queued.textContent).toContain(tmx.format.site)
    expect(queued.textContent).toContain(tmx.folder('工作/随笔'))
    expect(document.querySelector('#my-exports-heading')!.textContent).toBe(tmx.title)
  })

  it('links the space while the person can open it, and says so when they cannot', async () => {
    await boot([
      made('ready', { id: 'E-open' }),
      made('ready', { id: 'E-gone', space: { id: 'gone', name: 'Old space', open: false } }),
    ])
    expect(row('E-open').querySelector('a[href="/s/default/"]')).not.toBeNull()
    expect(row('E-gone').querySelector('a[href^="/s/"]')).toBeNull()
    expect(row('E-gone').textContent).toContain('Old space')
    expect(row('E-gone').textContent).toContain(tmx.spaceGone)
  })

  it('downloads a ready export with a plain link, and offers no download for the others', async () => {
    await boot([
      made('ready'),
      made('queued'),
      made('running'),
      made('failed', { error: 'the room is full' }),
      made('expired'),
    ])
    const a = inRow('E-ready', tmx.download) as HTMLAnchorElement
    expect(a.tagName).toBe('A')
    expect(a.getAttribute('href')).toBe('/api/exports/E-ready/download')
    expect(a.hasAttribute('download')).toBe(true)
    for (const state of ['queued', 'running', 'failed', 'expired'])
      expect(inRow(`E-${state}`, tmx.download)).toBeUndefined()
    // Nothing was fetched for the file.
    expect(m!.requests.filter((r) => r.url.includes('/download'))).toEqual([])
  })

  it('says why a failed one failed as text, that a running one shows no bytes, and when an expired one ended', async () => {
    await boot([
      made('failed', { error: 'the room is <b>full</b>' }),
      made('running', { bytes: 2048 }),
      made('expired'),
      made('ready', { id: 'E-warn', warnings: ['assets/a.png'], missing: 1 }),
    ])
    expect(row('E-failed').querySelector('[data-slot="reason"]')!.textContent).toBe(
      tmx.reason('the room is <b>full</b>'),
    )
    expect(row('E-failed').querySelector('b')).toBeNull()
    // Only the state of a running export is told: no bytes, no bar.
    expect(row('E-running').textContent).toContain(tmx.state.running)
    expect(row('E-running').textContent).not.toContain(formatBytes(2048))
    expect(row('E-running').querySelector('[role="progressbar"]')).toBeNull()
    expect(row('E-expired').textContent).toContain(tmx.state.expired)
    await click(row('E-warn').querySelector('[data-slot="warnings"] button'))
    expect(row('E-warn').querySelector('[data-slot="warnings"]')!.textContent).toContain('assets/a.png')
  })

  it('says in the language of the page why an export failed or lacks something, from the codes', async () => {
    const lines = ['a: the bucket is away', 'b: something new', 'and 9 more']
    await boot([
      made('failed', { error: 'no room', errorCode: 'exports_full' }),
      made('failed', { id: 'E-new', error: 'something new', errorCode: 'new_code' }),
      made('ready', {
        id: 'E-lacks',
        warnings: lines,
        lacks: [
          { code: 'bucket', space: 'Notes', path: 'assets/a.png' },
          { code: 'constructor' },
          { code: 'more', count: 9 },
        ],
        missing: 11,
      }),
      // Not one for each line: the lines are shown.
      made('ready', { id: 'E-short', warnings: lines, lacks: [{ code: 'bucket' }], missing: 11 }),
    ])
    const reason = (id: string) => row(id).querySelector('[data-slot="reason"]')!.textContent
    const items = (id: string) => [...row(id).querySelectorAll('[data-slot="warnings"] li')].map((l) => l.textContent)
    expect(reason('E-failed')).toBe(tmx.reason(tmx.errors.exports_full!))
    expect(reason('E-new')).toBe(tmx.reason('something new'))
    for (const id of ['E-lacks', 'E-short']) await click(row(id).querySelector('[data-slot="warnings"] button'))
    expect(items('E-lacks')).toEqual([
      tmx.lackLine(['Notes', 'assets/a.png'], tmx.lacks.bucket!),
      'b: something new',
      tmx.lackMore(9),
    ])
    expect(items('E-short')).toEqual(lines)
  })

  it('says how many are kept of how many are allowed, and how much room they take', async () => {
    await boot([made('ready', { id: 'E1' }), made('ready', { id: 'E2', bytes: 1024 }), made('queued')])
    const text = document.querySelector('[data-slot="exports-limits"]')!.textContent
    expect(text).toBe(tmx.limits(2, 5, formatBytes(18423 + 1024), formatBytes(2 * 1024 ** 3)))
  })

  it('says there are none in one line under the heading, with no empty box', async () => {
    await boot([])
    const empty = document.querySelector('[data-slot="exports-empty"]')!
    expect(empty.textContent).toBe(tmx.empty)
    expect(document.querySelector('#my-exports-heading')?.textContent).toContain(tmx.title)
    expect(document.querySelector('[data-slot="my-exports"]')).toBeNull()
    expect(rowEls()).toEqual([])
  })

  it('stacks by the room the row has, not by the screen: a container query on the list', async () => {
    await boot([made('ready')])
    const ul = row('E-ready').parentElement!
    expect(ul.className).toContain('@container')
    expect(row('E-ready').outerHTML).not.toMatch(/(^|[\s"])md:/)
    expect(row('E-ready').querySelector('[class*="@lg:basis-0"]')).not.toBeNull()
  })

  it('has the state on the line of the buttons, centered with them', async () => {
    await boot([made('ready')])
    const li = row('E-ready')
    expect(li.className).toContain('items-center')
    const dot = li.querySelector('[data-slot="status-dot"]')!
    expect(dot.parentElement).toBe(li)
    expect(li.querySelector('[role="group"]')!.parentElement).toBe(li)
  })

  it('shows the error, and reads the list again when asked', async () => {
    m = await mount(page, {
      entries: (fx) => (fx.fail('GET', '/api/exports', 500, { code: 'internal' }, { times: 1 }), ['/settings/data']),
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => document.body.textContent!.includes(tmx.loadFailed), 'the error')
    expect(rowEls()).toEqual([])
    await click(
      [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === t.list.retry),
    )
    await settle(() => document.querySelector('[data-slot="exports-empty"]') !== null, 'the list')
  })

  it('is not offered on a server of one person', async () => {
    await boot([], undefined, 'single')
    await settle(() => document.querySelector('[data-slot="settings-dialog"]') !== null, 'the settings')
    expect(document.querySelector('[data-slot="my-exports"]')).toBeNull()
    expect(m!.requests.filter((r) => r.url === '/api/exports')).toEqual([])
  })

  it('keeps every control a finger can press', async () => {
    await boot([made('ready'), made('queued')])
    for (const [id, label] of [
      ['E-ready', tmx.download],
      ['E-ready', tmx.delete],
      ['E-queued', tmx.cancel],
    ] as const)
      expectTapArea(inRow(id, label), `${id} ${label}`)
  })
})

describe('deleting and canceling', () => {
  it('asks first, then removes a ready export and its row', async () => {
    await boot([made('ready'), made('ready', { id: 'E-keep' })])
    await click(inRow('E-ready', tmx.delete))
    await settle(() => alert() !== null, 'the question')
    expect(alert()!.textContent).toContain(tmx.deleteTitle)
    expect(deletes()).toEqual([])
    await click(alertButton(tmx.delete))
    await settle(() => row('E-ready') === null, 'the row to go')
    expect(deletes().map((r) => r.url)).toEqual(['/api/exports/E-ready'])
    expect(m!.fx.data.myExports.map((e) => e.id)).toEqual(['E-keep'])
    await settle(() => document.body.textContent!.includes(tmx.deleted), 'the notice')
  })

  it('keeps the export when the question is answered no', async () => {
    await boot([made('ready')])
    await click(inRow('E-ready', tmx.delete))
    await settle(() => alert() !== null, 'the question')
    await click(alertButton(tmx.keep))
    await settle(() => alert() === null, 'the question to close')
    expect(deletes()).toEqual([])
    expect(row('E-ready')).not.toBeNull()
  })

  it('calls a queued or running export off with the same call, worded as canceling', async () => {
    await boot([made('queued'), made('running')])
    expect(inRow('E-queued', tmx.delete)).toBeUndefined()
    await click(inRow('E-queued', tmx.cancel))
    await settle(() => alert() !== null, 'the question')
    expect(alert()!.textContent).toContain(tmx.cancelTitle)
    await click(alertButton(tmx.cancel))
    await settle(() => row('E-queued') === null, 'the row to go')
    expect(deletes().map((r) => r.url)).toEqual(['/api/exports/E-queued'])
    expect(row('E-running')).not.toBeNull()
  })

  it('says so when the server refuses, and keeps the row', async () => {
    await boot([made('ready')])
    m!.fx.fail('DELETE', '/api/exports/E-ready', 404, { code: 'not_found' }, { times: 1 })
    await click(inRow('E-ready', tmx.delete))
    await settle(() => alert() !== null, 'the question')
    await click(alertButton(tmx.delete))
    await settle(() => document.querySelector('[data-sonner-toast]') !== null, 'the toast')
    expect(row('E-ready')).not.toBeNull()
  })
})

describe('while something is being made', () => {
  it('reads the list again until it is ready, then stops', async () => {
    await boot([made('queued')])
    expect(row('E-queued').dataset.state).toBe('queued')
    const rec = m!.fx.data.myExports[0]
    rec.state = 'running'
    await settle(() => row('E-queued').dataset.state === 'running', 'running')
    rec.state = 'ready'
    rec.bytes = 4096
    await settle(() => row('E-queued').dataset.state === 'ready', 'ready')
    expect(inRow('E-queued', tmx.download)).toBeDefined()
    const seen = lists()
    await new Promise((r) => setTimeout(r, 120))
    expect(lists()).toBe(seen)
  })

  it('does not poll a list with nothing being made', async () => {
    await boot([made('ready'), made('failed')])
    const seen = lists()
    await new Promise((r) => setTimeout(r, 120))
    expect(lists()).toBe(seen)
  })
})

describe('the words of the errors it may be given', () => {
  it('has a clear text for each refusal of a job', () => {
    for (const code of ['export_pending', 'export_limit', 'insufficient_storage'])
      expect(apiErrorText(code, {})!.length, code).toBeGreaterThan(20)
  })
})
