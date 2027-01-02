// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { ApiError, request } from '@/api/client'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { PressureBand } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { NewSpaceDialog } from '@/components/layout/NewSpaceDialog'
import { tc } from '@/i18n/console'
import { content } from '@/i18n'
import { tp } from '@/i18n/pressure'
import { t } from '@/i18n'
import { isStorageCause } from '@/lib/storageCause'
import { GIB, TIB } from '@/lib/storagePressure'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { tt } from '@/i18n/tenants'
import { pressSave, saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The storage budget part of "存储与同步": the pressure of the server, the one number that sets the budget, the advanced
// settings folded away, and what people are told when the server pauses attachments and new spaces.

beforeAll(installDomShims)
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
const SETTING = '/api/admin/settings/'
const puts = () =>
  m!.requests
    .filter((r) => r.method === 'PUT' && r.url.startsWith(SETTING))
    .map((r) => [r.url.slice(SETTING.length), JSON.parse(r.body!).value])
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const page = (
  band: PressureBand = 'elevated',
  scene: (d: FxMounted['fx']['data']) => void = () => {},
  delay?: (method: string) => number,
) =>
  mount(routes, {
    delay,
    entries: ['/admin/storage/budget'],
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.admin.pressureBand = band
        scene(d)
      },
    },
  })
const ready = () => settle(() => document.querySelector('[data-slot="storage-budget"]') !== null, 'the budget part')
// What the server last did, waits for and could not sync is one group.
const showActivity = () => click(document.querySelector('[data-slot="storage-activity"] button[aria-expanded="false"]'))

describe('the storage budget part', () => {
  it.each(['normal', 'elevated', 'high', 'critical'] as const)(
    'shows the %s band, the bar and the breakdown',
    async (band) => {
      m = await page(band)
      await ready()
      const root = document.querySelector<HTMLElement>('[data-slot="storage-budget"]')!
      expect(root.dataset.band).toBe(band)
      expect(root.querySelector('[data-slot="storage-band"]')!.textContent).toBe(tp.bands[band])
      const meter = root.querySelector('[role="meter"]')!
      expect(Number(meter.getAttribute('aria-valuenow'))).toBeGreaterThan(0)
      for (const label of Object.values(tp.used)) expect(root.textContent).toContain(label)
      // The red notice is for the critical band alone.
      expect(root.querySelector('[data-slot="storage-critical"]') !== null).toBe(band === 'critical')
      expect(document.querySelector('nav [aria-current="page"]')?.textContent).toBe(tc.sections.storage)
      await showActivity()
      // Lists, waits and the hosts.
      expect(root.querySelector('[data-slot="storage-recent"]')).not.toBeNull()
      expect(root.querySelector('[data-slot="storage-next"]')).not.toBeNull()
      expect(root.querySelector('[data-slot="storage-waits"]')).not.toBeNull()
      expect(root.querySelector('[data-slot="storage-partial-sync"]')!.textContent).toContain('github.com')
    },
  )

  it('says there is nothing to measure yet instead of 0% and 0 s when nothing was opened', async () => {
    m = await page('normal', (d) => {
      d.admin.pressureWaits = { restoreShare: 0, restoreP95Seconds: 0, opens: 0 }
    })
    await ready()
    await showActivity()
    expect(document.querySelector('[data-slot="storage-waits"]')).toBeNull()
    expect(document.querySelector('[data-slot="storage-waits-empty"]')!.textContent).toBe(tp.waits.none)
  })

  it('says in the critical band what the contract says, with the biggest users', async () => {
    m = await page('critical')
    await ready()
    const notice = document.querySelector<HTMLElement>('[data-slot="storage-critical"]')!
    expect(notice.getAttribute('role')).toBe('alert')
    expect(notice.textContent).toContain(tp.critical.body('97%'))
    expect(notice.textContent).toContain('Acme')
    expect(notice.textContent).toContain('Media archive')
  })

  it('warns when the tenants are allocated more than the budget', async () => {
    m = await page()
    await ready()
    expect(document.querySelector('[data-slot="storage-overcommit"]')).not.toBeNull()
    // The budget is the disk's 80% until set.
    expect(document.querySelector('[data-slot="storage-budget-current"]')!.textContent).toContain(tp.budget.fromDisk)
  })

  it('disables the budget while the page saves, so that nothing typed is lost', async () => {
    m = await page(
      'elevated',
      () => {},
      (method: string) => (method === 'PUT' ? 300 : 0),
    )
    await ready()
    await type(byLabel(tp.budget.label) as HTMLInputElement, '2')
    await pressSave()
    await settle(() => (byLabel(tp.budget.label) as HTMLInputElement).disabled, 'the field is disabled')
    await settle(() => saveBar() === null, 'saved')
    expect((byLabel(tp.budget.label) as HTMLInputElement).disabled).toBe(false)
  })

  it('is not offered to a tenant administrator', async () => {
    m = await page('elevated', (d) => {
      d.auth.users[0].siteAdmin = false
      d.auth.users[0].permissions = (d.auth.users[0].permissions ?? []).filter((k) => !k.startsWith('site.'))
    })
    await settle(() => text().includes(tc.sections.storage), 'the page')
    expect(document.querySelector('[data-slot="storage-budget"]')).toBeNull()
    expect(m.requests.some((r) => r.url.includes('/storage/pressure'))).toBe(false)
  })

  it('takes the budget as one number, at least 1 GiB, and goes back to the disk with null', async () => {
    m = await page()
    await ready()
    const field = byLabel(tp.budget.label) as HTMLInputElement
    // No Save of the form's own: the page's bar.
    expect(button(tp.budget.save)).toBeUndefined()
    await type(field, '0.5')
    await pressSave()
    await settle(() => text().includes(tp.budget.invalid), 'the message')
    await type(field, 'abc')
    await pressSave()
    expect(puts()).toEqual([])
    await type(byLabel(tp.budget.unit) as HTMLSelectElement, 'TiB')
    await type(field, '2')
    await savePage()
    await settle(() => puts().length === 1, 'the save')
    expect(puts()).toEqual([['storage.siteBudget', 2 * TIB]])
    await settle(() => !(button(tp.budget.useDisk) as HTMLButtonElement).disabled, 'the reset')
    expect(document.querySelector('[data-slot="storage-budget-current"]')!.textContent).toContain('2 TB')
    // "Use the disk" empties the field: a change like any other, written by the page's Save.
    await click(button(tp.budget.useDisk))
    expect(puts()).toHaveLength(1)
    await pressSave()
    await settle(() => puts().length === 2, 'the reset write')
    expect(puts()[1]).toEqual(['storage.siteBudget', null])
    await settle(
      () => document.querySelector('[data-slot="storage-budget-current"]')!.textContent!.includes(tp.budget.fromDisk),
      'the disk again',
    )
    expect((byLabel(tp.budget.label) as HTMLInputElement).value).toBe('')
    // A whole number of GiB is written as bytes.
    await type(byLabel(tp.budget.unit) as HTMLSelectElement, 'GiB')
    await type(byLabel(tp.budget.label) as HTMLInputElement, '1')
    await pressSave()
    await settle(() => puts().length === 3, 'the minimum')
    expect(puts()[2]).toEqual(['storage.siteBudget', GIB])
  })
})

describe('the advanced settings', () => {
  const open = async () => {
    m = await page()
    await ready()
    await click(document.querySelector('[data-slot="storage-advanced"] button[aria-expanded]'))
    await settle(() => byLabel(tp.advanced.fields.evictDays) !== null, 'the fields')
  }

  it('are collapsed by default and open on request', async () => {
    m = await page()
    await ready()
    const toggle = document.querySelector<HTMLButtonElement>('[data-slot="storage-advanced"] button[aria-expanded]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(byLabel(tp.advanced.fields.evictDays)).toBeNull()
    expect(byLabel(tp.advanced.preset)).toBeNull()
    await click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect((byLabel(tp.advanced.preset) as HTMLSelectElement).value).toBe('balanced')
    expect((byLabel(tp.advanced.fields.evictDays) as HTMLInputElement).value).toBe('30')
    expect((byLabel(tp.advanced.fields.bandCritical) as HTMLInputElement).value).toBe('95')
    expect((byLabel(tp.advanced.fields.concurrency) as HTMLInputElement).value).toBe('2')
  })

  it('writes only what changed, as one document, and puts a field back to the preset with null', async () => {
    await open()
    await type(byLabel(tp.advanced.preset) as HTMLSelectElement, 'aggressive')
    // What the preset sets shows as its own until it is set by hand.
    expect((byLabel(tp.advanced.fields.evictDays) as HTMLInputElement).value).toBe('14')
    await type(byLabel(tp.advanced.fields.protectHours) as HTMLInputElement, '48')
    expect(button(tp.advanced.save)).toBeUndefined()
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    await pressSave()
    await settle(() => puts().length === 1, 'the save')
    expect(puts()).toEqual([['storage.advanced', { preset: 'aggressive', protectHours: 48 }]])
    // It is there from the typing on, and can be pressed again once the save has ended.
    const reset = () => byLabel(tp.advanced.resetFor(tp.advanced.fields.protectHours)) as HTMLButtonElement | null
    await settle(() => saveBar() === null && reset()?.disabled === false, 'the reset button')
    expect(byLabel(tp.advanced.resetFor(tp.advanced.fields.evictDays))).toBeNull()
    await click(byLabel(tp.advanced.resetFor(tp.advanced.fields.protectHours)))
    expect((byLabel(tp.advanced.fields.protectHours) as HTMLInputElement).value).toBe('24')
    await pressSave()
    await settle(() => puts().length === 2, 'the reset write')
    expect(puts()[1]).toEqual(['storage.advanced', { protectHours: null }])
  })

  it('refuses a value outside its range, and bands that do not increase, before asking the server', async () => {
    await open()
    await type(byLabel(tp.advanced.fields.evictDays) as HTMLInputElement, '400')
    await pressSave()
    await settle(() => text().includes(tp.advanced.invalid(tp.advanced.fields.evictDays)), 'the message')
    await type(byLabel(tp.advanced.fields.evictDays) as HTMLInputElement, '30')
    await type(byLabel(tp.advanced.fields.concurrency) as HTMLInputElement, '17')
    await pressSave()
    await settle(() => text().includes(tp.advanced.invalid(tp.advanced.fields.concurrency)), 'the message')
    await type(byLabel(tp.advanced.fields.concurrency) as HTMLInputElement, '2')
    await type(byLabel(tp.advanced.fields.bandHigh) as HTMLInputElement, '60')
    await pressSave()
    await settle(() => text().includes(tp.advanced.invalidBands), 'the bands')
    expect(puts()).toEqual([])
  })

  it('sends nothing when nothing changed', async () => {
    await open()
    expect(saveBar()).toBeNull()
    expect(button(tp.advanced.save)).toBeUndefined()
    expect(puts()).toEqual([])
  })

  it('keeps what was typed when they are folded away, counts with the budget, and Discard puts both back', async () => {
    await open()
    await type(byLabel(tp.advanced.fields.protectHours) as HTMLInputElement, '48')
    await type(byLabel(tp.budget.label) as HTMLInputElement, '3')
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(2))
    expect(
      byLabel(tp.advanced.fields.protectHours)!.closest('[data-slot="settings-row"]')!.hasAttribute('data-changed'),
    ).toBe(true)
    await click(document.querySelector('[data-slot="storage-advanced"] button[aria-expanded]'))
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(2))
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect((byLabel(tp.budget.label) as HTMLInputElement).value).toBe('')
    await click(document.querySelector('[data-slot="storage-advanced"] button[aria-expanded]'))
    expect((byLabel(tp.advanced.fields.protectHours) as HTMLInputElement).value).toBe('24')
    expect(puts()).toEqual([])
  })
})

describe('what people are told when the server pauses attachments and new spaces', () => {
  const words = {
    upload_attachment: content === 'en-US' ? 'Can’t upload attachments right now' : '暂时无法上传附件',
    create_space: content === 'en-US' ? 'Can’t create a space right now' : '暂时无法新建空间',
  }
  const notified = content === 'en-US' ? 'The site administrators have been notified.' : '已通知站点管理员'
  const refused = async (path: string, init: Parameters<typeof request>[1]) => {
    try {
      await request(path, init)
    } catch (e) {
      return e as ApiError
    }
    throw new Error('the request was not refused')
  }
  const upload = () => refused('/spaces/x/pages/y/assets?name=a.png', { method: 'POST', blob: new Blob(['x']) })
  const create = () => refused('/spaces', { method: 'POST', body: { name: 'New' } })

  it('tells an ordinary person the plain sentence, and nothing of storage', async () => {
    m = await page('critical', (d) => {
      d.auth.users[0].siteAdmin = false
      d.auth.users[0].role = 'member'
    })
    const up = await upload()
    expect([up.status, up.code]).toEqual([503, 'temporarily_unavailable'])
    expect(up.message).toContain(words.upload_attachment)
    expect(up.message).not.toContain(notified)
    expect(isStorageCause(up)).toBe(false)
    const sp = await create()
    expect(sp.message).toContain(words.create_space)
    expect(sp.message).not.toContain(notified)
  })

  it('adds that the site administrators were told, for a tenant administrator', async () => {
    m = await page('critical', (d) => {
      d.auth.users[0].siteAdmin = false
    })
    const up = await upload()
    expect(up.message).toContain(words.upload_attachment)
    expect(up.message).toContain(notified)
    expect(isStorageCause(up)).toBe(false)
    expect((await create()).message).toContain(notified)
  })

  it('names the cause to a site administrator, with a way to the page', async () => {
    m = await page('critical')
    const up = await upload()
    expect(up.message).toContain(words.upload_attachment)
    expect(up.message).not.toContain(notified)
    expect(isStorageCause(up)).toBe(true)
    // A new space is refused the same way, and the dialog links to the budget.
    await m.unmount()
    m = await mount(<NewSpaceDialog open onOpenChange={() => {}} onCreated={() => {}} />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void (d.admin.pressureBand = 'critical') },
      entries: ['/'],
    })
    await settle(() => document.querySelector('[role="dialog"] input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'Another')
    await click(button(t.spaces.create))
    await settle(() => text().includes(words.create_space), 'the refusal')
    const link = document.querySelector<HTMLAnchorElement>('[role="dialog"] a[href="/admin/storage/usage?open=budget"]')
    expect(link?.textContent).toBe(tp.refused.storageLink)
    expect(MOCK_ADMIN.username).toBeTruthy()
  })

  it('shows no link to an ordinary person in the new-space dialog', async () => {
    m = await mount(<NewSpaceDialog open onOpenChange={() => {}} onCreated={() => {}} />, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.admin.pressureBand = 'critical'
          d.auth.users[0].siteAdmin = false
          d.auth.users[0].role = 'member'
        },
      },
      entries: ['/'],
    })
    await settle(() => document.querySelector('[role="dialog"] input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'Another')
    await click(button(t.spaces.create))
    await settle(() => text().includes(words.create_space), 'the refusal')
    expect(document.querySelector('[role="dialog"] a[href="/admin/storage/usage?open=budget"]')).toBeNull()
  })
})

describe('the attachment cache', () => {
  const tcache = tp.cache
  const part = () => document.querySelector<HTMLElement>('[data-slot="attachment-cache"]')!
  const pick = (label: string) => part().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
  const input = (label: string) => part().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!

  it('says what each choice does, by the size that counts', async () => {
    m = await page()
    await settle(() => part() !== null, 'the cache')
    expect(pick(tcache.mode).value).toBe('small')
    expect(part().textContent).toContain(tcache.does.small('5 MB'))
    // An eighth of the capacity is less than 5 MB: that is what is kept.
    await type(pick(tcache.cap), String(16 * 1024 ** 2))
    expect(part().textContent).toContain(tcache.does.smallByCap('2 MB'))
    await type(pick(tcache.mode), 'all')
    expect(part().textContent).toContain(tcache.does.all('16 MB'))
    await type(pick(tcache.mode), 'none')
    expect(part().textContent).toContain(tcache.does.none)
    await settle(() => pick(tcache.cap) === null, 'the capacity goes away')
  })

  it('writes only what was changed, and nothing the advanced form holds', async () => {
    m = await page()
    await settle(() => part() !== null, 'the cache')
    await type(input(tcache.days), '30')
    await type(input(tcache.maxFile), '2')
    await type(pick(tcache.cap), String(16 * 1024 ** 2))
    await savePage()
    expect(puts()).toEqual([
      [
        'storage.advanced',
        { attachmentCacheMaxFileBytes: 2 * 1024 ** 2, attachmentCacheDays: 30, attachmentCacheBytes: 16 * 1024 ** 2 },
      ],
    ])
    expect(saveBar()).toBeNull()
    expect(input(tcache.days).value).toBe('30')
    // Back to the automatic capacity.
    await type(pick(tcache.cap), 'auto')
    await savePage()
    expect(puts().at(-1)).toEqual(['storage.advanced', { attachmentCacheBytes: null }])
  })

  it('refuses what the server would, and sends nothing', async () => {
    m = await page()
    await settle(() => part() !== null, 'the cache')
    await type(input(tcache.days), '0')
    await pressSave()
    expect(part().textContent).toContain(tcache.invalid.days)
    await type(input(tcache.days), '7')
    await type(pick(tcache.cap), 'custom')
    await settle(() => input(tcache.customSize) !== null, 'the size')
    await type(pick(tcache.unitOf(tcache.customSize)), 'MB')
    await type(input(tcache.customSize), '15')
    await pressSave()
    expect(part().textContent).toContain(tcache.invalid.cap)
    expect(puts()).toEqual([])
  })
})
