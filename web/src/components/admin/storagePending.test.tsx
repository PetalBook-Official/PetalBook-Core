// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { longDate } from '@/lib/time'
import { sceneOfOwnSpaces } from '@/api/fixtures/data/ownMoves'
import type { StorageDue } from '@/api/types'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { scrollFadeDownClass } from '@/components/ui/scroll-fade'
import { tor } from '@/i18n/ownRepo'
import { StoragePending } from './StoragePending'

// Who is not done with the move to repositories of their own, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const due = (assets: number): StorageDue => ({
  missing: ['assets'],
  dueSpaces: 0,
  dueAssets: assets,
  deadline: null,
  assetsDeadline: '2027-01-20T00:00:00Z',
  until: null,
  reason: '',
})
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="pending-row"]')]
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].findLast((b) => b.textContent?.trim() === label)!
const asked = () => m!.requests.filter((r) => r.url.startsWith('/api/admin/storage/people')).map((r) => r.url)

async function open(change?: (d: FixtureData) => void) {
  m = await mount(<StoragePending />, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        sceneOfOwnSpaces(d, 2, Date.now())
        d.area.own.people[d.auth.users[0]!.id] = due(2)
        change?.(d)
      },
    },
  })
  await settle(() => rows().length > 0, 'the list')
}

describe('who is not done', () => {
  it('filters by what is lacking', async () => {
    await open()
    expect(asked()[0]).toContain('missing=any')
    await click(button(tor.pending.assets))
    await settle(() => asked().some((u) => u.includes('missing=assets')), 'the filtered list')
  })

  it('lists them without lines, in a box that fades where there are more', async () => {
    await open()
    const list = rows()[0]!.closest('ul')!
    expect(list.closest('[class*="divide-"]')).toBeNull()
    expect(list.parentElement!.className).toContain(scrollFadeDownClass)
  })

  it('prolongs the last day of one person', async () => {
    await open()
    const row = rows()[0]!
    const name = row.querySelector('span')!.textContent!
    await click(byLabel(tor.pending.actions(name)) as HTMLElement)
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    await click(document.querySelector<HTMLElement>('[role="menuitem"]')!)
    await settle(() => document.querySelector('input[type="date"]') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('input[type="date"]')!, '2099-03-01')
    await click(button(tor.pending.prolongConfirm))
    await settle(() => m!.requests.some((r) => r.method === 'PUT'), 'the request')
    const put = m!.requests.find((r) => r.method === 'PUT')!
    expect(put.url).toBe('/api/admin/storage/extension')
    expect(JSON.parse(put.body!)).toMatchObject({ kind: 'user', until: new Date('2099-03-01T23:59:59').toISOString() })
  })

  async function prolonging() {
    const row = rows()[0]!
    const name = row.querySelector('span')!.textContent!
    await click(byLabel(tor.pending.actions(name)) as HTMLElement)
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    await click(document.querySelector<HTMLElement>('[role="menuitem"]')!)
    await settle(() => document.querySelector('input[type="date"]') !== null, 'the dialog')
    return document.querySelector<HTMLInputElement>('input[type="date"]')!
  }

  it('shows the present last day and takes only a later one', async () => {
    await open()
    const field = await prolonging()
    expect(document.body.textContent).toContain(tor.pending.present(longDate('2027-01-20T00:00:00Z')))
    const present = new Date('2027-01-20T00:00:00Z')
    const next = new Date(present.getFullYear(), present.getMonth(), present.getDate() + 1)
    const pad = (n: number) => String(n).padStart(2, '0')
    expect(field.min).toBe(`${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`)
  })

  it('does not say that none were prolonged', async () => {
    await open()
    const said = vi.spyOn(toast, 'success')
    m!.fx.reply('PUT', '/api/admin/storage/extension', { until: '2099-03-01T00:00:00Z', spaces: 0, writable: 0 })
    await type(await prolonging(), '2099-03-01')
    await click(button(tor.pending.prolongConfirm))
    await settle(() => document.querySelector('input[type="date"]') === null, 'the dialog closed')
    expect(said.mock.calls.map((c) => c[0])).toEqual([])
    said.mockRestore()
  })

  it('counts the attachments while they go with the notes, and never says all is done while some are not', async () => {
    await open((d) => {
      d.admin.settings.find((x) => x.key === 'storage.remotes.scope')!.site.value = 'all'
    })
    const counts = { stay: 0, released: 0, exempt: 0, people: 1, organizations: 0 }
    m!.fx.reply('GET', '/api/admin/storage', {
      ...(m!.fx.call('GET', '/api/admin/storage').body as object),
      preview: { refused: '', ...counts, own: 5, due: 0, assets: { ...counts, own: 1, due: 2, inHistory: 0 } },
    })
    await m!.qc.invalidateQueries()
    const totals = () => document.querySelector('[data-slot="pending-totals"]')?.textContent ?? ''
    await settle(() => totals().includes(tor.pending.done(3, 5)), 'the attachments counted')
  })
})
