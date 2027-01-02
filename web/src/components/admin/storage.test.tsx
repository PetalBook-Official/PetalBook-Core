// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { sharedSpace } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import { SidebarProvider } from '@/components/ui/sidebar'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { ta } from '@/i18n/admin'
import { tc } from '@/i18n/console'
import { dayToCome } from '@/lib/time'
import { ts } from '@/i18n/storage'
import { tor } from '@/i18n/ownRepo'
import { tt } from '@/i18n/tenants'
import {
  byLabel,
  chooseChip,
  click,
  installDomShims,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import {
  closeHelp,
  openLine,
  openRows,
  pressSave,
  saveBar,
  savePage,
  revealSetting,
  customValue,
} from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The administrators' page for the storage policy, what the spaces list shows of each space's copy
// on the server, and the notice a space shows while it needs a remote.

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
      <Route path="/s/:space" element={<SpaceGate />}>
        <Route index element={<div>the pages of the space</div>} />
      </Route>
    </Routes>
  </SidebarProvider>
)
const text = () => document.body.textContent ?? ''
const rows = () => [...document.querySelectorAll<HTMLElement>('tbody tr[data-space]')]
const rowOf = (name: string) => rows().find((r) => r.querySelector('th')?.textContent?.includes(name))!
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].findLast((e) => e.textContent?.trim() === label)!
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label) as
    HTMLButtonElement | undefined
// The writes of the policy: the rules in one request, the other settings one each with its key and its value.
const SETTING = '/api/admin/settings/'
const RULES = '/api/admin/storage/rules'
const puts = () =>
  m!.requests
    .filter((r) => r.method === 'PUT' && (r.url.startsWith(SETTING) || r.url === RULES))
    .map((r) =>
      r.url === RULES ? ['rules', JSON.parse(r.body!)] : [r.url.slice(SETTING.length), JSON.parse(r.body!).value],
    )
// The platforms people can connect an account to (their own page of connections lists them).
const platforms = (fx: FixtureServer) =>
  fx.reply('GET', '/api/account/links', {
    providers: [
      { id: 'github', type: 'github', host: 'github.com', name: 'GitHub', configured: true, connection: null },
    ],
  })
// What the server works out for a space that must have a remote by a day: its notice.
const notice = (overdue: boolean) => ({
  required: 'any',
  deadline: new Date(Date.now() + (overdue ? -1 : 30) * 86_400_000).toISOString(),
  overdue,
})

async function openMenu(name: string) {
  // On a slow runner the menu of the previous action can still be mounted, and
  // a click can be lost: click the trigger until it says it is open, then wait
  // for its items.
  const trigger = byLabel(ta.spaces.moreFor(name)) as HTMLElement
  const open = () =>
    trigger.getAttribute('aria-expanded') === 'true' && document.querySelectorAll('[role="menuitem"]').length > 0
  const until = Date.now() + 5_000
  while (Date.now() < until) {
    if (open()) return
    if (trigger.getAttribute('aria-expanded') !== 'true') await click(trigger)
    const retry = Date.now() + 1_000
    while (!open() && Date.now() < retry) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20))
      })
    }
  }
  if (!open()) throw new Error('never happened: the actions')
}

const storagePage = (delay?: (method: string) => number) =>
  mount(routes, { entries: ['/admin/storage/settings'], signIn: true, fixtures: { mode: 'accounts' }, delay })

// The lines of the rules page, one open at a time: a control is there once its line is open.
const line = (field: string) => document.querySelector<HTMLElement>(`[data-setting-id="storage-line:${field}"]`)
const said = (field: string) => line(field)?.textContent ?? ''
const value = (field: string) => line(field)!.querySelector('[data-slot="setting-value"]')!.textContent
const open = (field: string) => openLine(`storage-line:${field}`)
// The rules for people's own repositories are one group of the storage settings.
const ready = async () => {
  await revealSetting('storage.remotes.scope')
  await settle(() => line('scope') !== null, 'the form')
}
const inLine = async (field: string, label: string) => {
  await open(field)
  await customValue(line(field))
  return line(field)!.querySelector(`:is(input, select)[aria-label="${label}"]`) as HTMLInputElement
}
const typeIn = async (field: string, label: string, v: string) => type(await inLine(field, label), v)
const select = (label: string) => byLabel(label) as HTMLSelectElement
const values = (label: string) => [...select(label).options].map((o) => o.value)
// The levels of the notes (the first choice) and, set apart, of the attachments: one radio button each, in its line.
const levelLine = (n: number) => (n === 0 ? 'scope' : 'assetsScope')
const choice = (n = 0) => line(levelLine(n))?.querySelector<HTMLElement>('[data-slot="level-choice"]')
const radio = (level: string, n = 0) => choice(n)!.querySelector<HTMLInputElement>(`[data-level="${level}"] input`)!
const chosen = async (n = 0) => {
  await open(levelLine(n))
  return choice(n)!.querySelector<HTMLInputElement>('input:checked')!.closest('label')!.dataset.level
}
const choose = async (level: string, n = 0) => {
  await open(levelLine(n))
  await click(radio(level, n))
}
// The page of a site whose level is already this one.
const storedLevel = (level: 'new' | 'all') =>
  mount(routes, {
    entries: (fx) => {
      fx.call('PUT', '/api/admin/settings/storage.remotes.scope', { value: level })
      return ['/admin/storage/rules']
    },
    signIn: true,
    fixtures: { mode: 'accounts' },
  })

describe('the storage page', () => {
  it('is a section of the administration, with the defaults of the policy', async () => {
    m = await storagePage()
    await ready()
    expect(document.querySelector('nav [aria-current="page"]')?.textContent).toBe(tc.sections.storage)
    // One line each, with what it is now; nothing is open, and there is nothing to save.
    expect(value('scope')).toBe(ts.admin.remotes.scopeOptions.suggest)
    expect(value('hosts')).toBe(ts.admin.hosts.more('github.com', 4))
    expect(value('maxMiB')).toBe(ts.admin.local.none)
    expect(document.querySelector('[data-slot="setting-panel"]')).toBeNull()
    // Nothing is asked: no platform and no days, and no count of spaces where there is none.
    expect(line('grace')).toBeNull()
    expect(line('require')).toBeNull()
    expect(line('affected')).toBeNull()
    expect(await chosen()).toBe('suggest')
    expect(said('scope')).toContain(ts.admin.remotes.affected(0, 0, 0))
    // What the site never does, and its Git, are behind the first "?".
    expect(document.querySelector('[data-slot="git-note"]')).toBeNull()
    await click(document.querySelector('[data-slot="help-popover"]'))
    await settle(() => text().includes(ts.admin.intro), 'the help')
    expect(text()).toContain(ts.admin.git('2.53.0', true))
    expect(text()).toContain(ts.admin.cache.help)
    expect(text()).toContain(ts.admin.cache.automatic)
    await closeHelp()
  })

  it('offers the four levels, says what each does, and takes the platform and days only when one asks', async () => {
    m = await storagePage()
    await ready()
    await open('scope')
    for (const level of ['off', 'suggest', 'new', 'all'] as const) {
      expect(radio(level)).toBeTruthy()
      expect(choice()!.textContent).toContain(ts.admin.remotes.scopeHelp[level])
    }
    await choose('off')
    expect(line('require')).toBeNull()
    await choose('all')
    await settle(() => line('require') !== null && line('grace') !== null, 'the platform and the days')
    expect(value('grace')).toBe(ts.admin.remotes.days('30'))
    expect(value('require')).toBe(ts.admin.remotes.requireAny)
    expect((await inLine('require', ts.admin.remotes.require)).disabled).toBe(false)
    expect((await inLine('grace', ts.admin.remotes.graceDays)).disabled).toBe(false)
    // One line open at a time.
    expect(document.querySelectorAll('[data-slot="open-row"][aria-expanded="true"]')).toHaveLength(1)
  })

  it('says nothing of attachments until they are set apart, and sends none of their values while joined', async () => {
    m = await storagePage()
    await ready()
    expect(line('assetsScope')).toBeNull()
    expect(text()).not.toContain(tor.rules.assetsHelp)
    await choose('new')
    await settle(() => document.querySelector('[data-slot="storage-preview"]') !== null, 'the preview')
    expect(document.querySelector('[data-slot="storage-preview"]')!.textContent).not.toContain(tor.rules.assetsLabel)
    await savePage()
    await settle(() => puts().length === 1, 'the save')
    expect(puts()).toEqual([['rules', { remotes: { scope: 'new' } }]])
  })

  it('writes both levels in one request when attachments are set apart', async () => {
    m = await storagePage()
    await ready()
    await settle(() => choice() !== undefined, 'the form')
    await click(byLabel(tor.rules.separate) as HTMLElement)
    await settle(() => line('assetsScope') !== null, "the attachments' levels")
    // They begin as the notes are.
    expect(await chosen(1)).toBe('suggest')
    await choose('all', 1)
    await typeIn('assetsGrace', tor.rules.assetsDays, '45')
    await settle(() => document.querySelector('[data-slot="storage-preview"]') !== null, 'the preview')
    await savePage()
    await settle(() => puts().length === 1, 'the save')
    expect(puts()).toEqual([['rules', { assets: { separate: true, scope: 'all', graceDays: 45 } }]])
  })

  it('writes the level, the platform and the days in one request, and shows how many spaces it touches', async () => {
    m = await mount(routes, {
      entries: (fx) => {
        platforms(fx)
        return ['/admin/storage/rules']
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => choice() !== undefined, 'the form')
    await choose('new')
    await open('require')
    await settle(() => values(ts.admin.remotes.require).includes('github'), 'the platform')
    await type(select(ts.admin.remotes.require), 'github')
    await typeIn('grace', ts.admin.remotes.graceDays, '10')
    await typeIn('maxMiB', ts.admin.local.maxBytes, '5')
    // How many spaces the requirement asks something of is the server's to count.
    const stored = m.fx.call('GET', '/api/admin/storage').body as object
    m.fx.reply('GET', '/api/admin/storage', { ...stored, affected: { inGrace: 1, overdue: 0, exempt: 0 } })
    // Two parts of the policy are changed (the remote's rules, the limit of local spaces).
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(2))
    await savePage()
    await settle(() => puts().length === 2, 'the save')
    expect(puts()).toEqual([
      ['rules', { remotes: { require: 'github', graceDays: 10, scope: 'new' } }],
      ['storage.localSpaces.maxBytes', 5 * 1024 ** 2],
    ])
    // A count above none is a line of its own, which says it without being opened.
    await settle(() => line('affected') !== null, 'the count of spaces in their grace period')
    expect(value('affected')).toBe(ts.admin.remotes.inGraceShort(1))
    await open('affected')
    expect(said('affected')).toContain(ts.admin.remotes.affected(1, 0, 0))
    expect(value('maxMiB')).toBe('5 MiB')
    // Saved: nothing is changed any more, so there is no bar and nothing more is sent.
    await settle(() => saveBar() === null, 'the bar gone')
    expect(puts()).toHaveLength(2)
  })

  it('writes the level and the days together when it stops asking', async () => {
    m = await storedLevel('new')
    await ready()
    await typeIn('grace', ts.admin.remotes.graceDays, '10')
    await choose('suggest')
    // The days typed stay in view while they are still to be saved.
    expect(value('grace')).toBe(ts.admin.remotes.days('10'))
    await savePage()
    await settle(() => puts().length === 1, 'the save')
    expect(puts()).toEqual([['rules', { remotes: { scope: 'suggest', graceDays: 10 } }]])
  })

  it('drops what was typed for a level that was only tried', async () => {
    m = await storagePage()
    await ready()
    await choose('new')
    await typeIn('grace', ts.admin.remotes.graceDays, '10')
    await choose('suggest')
    await settle(() => line('grace') === null, 'the days gone')
    await choose('new')
    expect((await inLine('grace', ts.admin.remotes.graceDays)).value).toBe('30')
    await choose('suggest')
    expect(saveBar()).toBeNull()
  })

  it('disables the form while the page saves, so that nothing typed is lost', async () => {
    m = await storagePage((method: string) => (method === 'PUT' ? 300 : 0))
    await ready()
    await typeIn('maxMiB', ts.admin.local.maxBytes, '5')
    await pressSave()
    await settle(() => (byLabel(ts.admin.local.maxBytes) as HTMLInputElement).disabled, 'the field is disabled')
    await settle(() => saveBar() === null, 'saved')
    expect((byLabel(ts.admin.local.maxBytes) as HTMLInputElement).disabled).toBe(false)
  })

  it('marks the fields that differ, and Discard puts them back without a request', async () => {
    m = await storagePage()
    await ready()
    const mark = (field: string) => line(field)!.querySelector('[data-slot="changed-mark"]')
    expect(mark('maxMiB')).toBeNull()
    await typeIn('maxMiB', ts.admin.local.maxBytes, '5')
    expect(mark('maxMiB')!.textContent).toBe(tt.settings.changed)
    // Typed back to what the server has: no change.
    await typeIn('maxMiB', ts.admin.local.maxBytes, '')
    expect(saveBar()).toBeNull()
    await choose('new')
    await typeIn('grace', ts.admin.remotes.graceDays, '10')
    await typeIn('maxMiB', ts.admin.local.maxBytes, '5')
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(value('maxMiB')).toBe(ts.admin.local.none)
    await choose('new')
    expect((await inLine('grace', ts.admin.remotes.graceDays)).value).toBe('30')
    await choose('suggest')
    expect(puts()).toHaveLength(0)
  })

  it('undoes one line alone, with what was typed for the level it leaves', async () => {
    m = await storagePage()
    await ready()
    await choose('new')
    await typeIn('grace', ts.admin.remotes.graceDays, '10')
    await typeIn('maxMiB', ts.admin.local.maxBytes, '5')
    await click(line('scope')!.querySelector('[data-slot="undo-row"]'))
    await settle(() => line('grace') === null, 'the days gone')
    expect(value('scope')).toBe(ts.admin.remotes.scopeOptions.suggest)
    expect(value('maxMiB')).toBe('5 MiB')
    await click(line('maxMiB')!.querySelector('[data-slot="undo-row"]'))
    await settle(() => saveBar() === null, 'nothing to save')
  })

  it('stops at the first refusal, keeps what was typed and shows it above the button', async () => {
    m = await mount(routes, {
      entries: (fx) => {
        platforms(fx)
        fx.fail('PUT', RULES, 409, { code: 'provider_not_configured' })
        return ['/admin/storage/rules']
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(() => choice() !== undefined, 'the form')
    await choose('new')
    await open('require')
    await settle(() => values(ts.admin.remotes.require).includes('github'), 'the platform')
    await type(select(ts.admin.remotes.require), 'github')
    await savePage()
    await settle(() => said('scope').includes(tor.rules.refused.noPlatform), 'the refusal')
    // The refused line opens for it.
    expect(line('scope')!.dataset.open).toBe('')
    // The rules were refused whole, and the form still has what was typed.
    expect(puts()).toEqual([['rules', { remotes: { require: 'github', scope: 'new' } }]])
    expect(await chosen()).toBe('new')
    await open('require')
    expect(select(ts.admin.remotes.require).value).toBe('github')
  })

  it('no longer edits the settings the storage budget replaced', async () => {
    m = await storagePage()
    await ready()
    await openRows()
    // The five keys are gone from the page, and from what the page writes.
    for (const label of [
      'Evict after (days)',
      'Budget for clones (GiB)',
      'Keep free on the disk (GiB)',
      'Attachment cache (MiB)',
      '多少天没用就清掉',
      '磁盘至少留多少（GiB）',
      '附件缓存（MiB）',
    ])
      expect(byLabel(label), label).toBeNull()
    // Nothing is changed, so nothing could be sent.
    expect(saveBar()).toBeNull()
    expect(buttonIn(document, ts.admin.save)).toBeUndefined()
    expect(puts()).toHaveLength(0)
    for (const [key] of puts())
      expect([
        'cache.evictAfterDays',
        'cache.minIdleHours',
        'cache.clonesBytes',
        'cache.minFreeBytes',
        'cache.assetsBytes',
      ]).not.toContain(key)
    const keys = (m.fx.call('GET', '/api/admin/settings').body as { settings: { key: string }[] }).settings.map(
      (x) => x.key,
    )
    for (const gone of [
      'cache.evictAfterDays',
      'cache.minIdleHours',
      'cache.clonesBytes',
      'cache.minFreeBytes',
      'cache.assetsBytes',
    ])
      expect(keys).not.toContain(gone)
    expect(keys).toEqual(expect.arrayContaining(['storage.siteBudget', 'storage.advanced']))
  })

  it('switches the exemption of spaces on their own storage, saved with the page', async () => {
    m = await storagePage()
    await ready()
    await settle(() => byLabel(ts.admin.assets.ownExemptLabel) !== null, 'the exemption')
    const sw = byLabel(ts.admin.assets.ownExemptLabel) as HTMLElement
    expect(sw.getAttribute('aria-checked')).toBe('true')
    const row = sw.closest('li[data-key]') as HTMLElement
    await openRows(row)
    expect(row.textContent).toContain(ts.admin.assets.ownExemptHelp)
    await click(sw)
    expect(row.dataset.key).toBe('storage.assets.ownStorageExempt')
    expect(buttonIn(row, tt.settings.save)).toBeUndefined()
    await pressSave()
    await settle(() => puts().length === 1, 'the save')
    expect(puts()).toEqual([['storage.assets.ownStorageExempt', false]])
  })

  it('refuses numbers outside their ranges before asking the server', async () => {
    m = await storagePage()
    await ready()
    await choose('new')
    await typeIn('grace', ts.admin.remotes.graceDays, '400')
    await open('hosts')
    await pressSave()
    // Each refusal is in its own line, which opens.
    await settle(() => said('grace').includes(ts.admin.cache.invalid), 'the message')
    expect(line('grace')!.dataset.open).toBe('')
    expect(puts()).toHaveLength(0)
    await typeIn('grace', ts.admin.remotes.graceDays, '30')
    await typeIn('maxMiB', ts.admin.local.maxBytes, '0')
    await open('hosts')
    await pressSave()
    await settle(() => said('maxMiB').includes(ts.admin.cache.invalid), 'the message')
    expect(line('maxMiB')!.dataset.open).toBe('')
    expect(puts()).toHaveLength(0)
  })

  it.each([
    ['provider_not_configured', tor.rules.refused.noPlatform],
    ['conflict', tor.rules.refused.noOwnPlace],
  ] as const)('says why the level is refused, beside it: %s', async (code, reason) => {
    m = await mount(routes, {
      entries: (fx) => {
        fx.fail('PUT', RULES, 409, { code, message: 'raw words' })
        return ['/admin/storage/rules']
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await ready()
    await choose('new')
    await open('maxMiB')
    await pressSave()
    await settle(() => said('scope').includes(reason), 'the refusal')
    expect(line('scope')!.dataset.open).toBe('')
    expect(text()).not.toContain('raw words')
  })
})

describe('what saving the rules would do', () => {
  const preview = (over: object) => ({
    refused: '',
    stay: 0,
    own: 0,
    due: 0,
    people: 0,
    organizations: 0,
    released: 0,
    ...over,
  })
  const answering = (over: object) =>
    mount(routes, {
      entries: (fx) => {
        const stored = fx.call('GET', '/api/admin/storage').body as object
        fx.reply('GET', '/api/admin/storage', { ...stored, preview: preview(over) })
        return ['/admin/storage/rules']
      },
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
  const box = () => document.querySelector('[data-slot="storage-preview"]')

  it('counts before the save, and writes nothing', async () => {
    m = await answering({ due: 7, people: 5, organizations: 2 })
    await ready()
    expect(box()).toBeNull()
    await choose('all')
    await settle(() => box() !== null, 'the preview')
    // It stays when the line is closed again.
    await open('hosts')
    expect(box()!.textContent).toContain(tor.rules.due(7, 5, 2))
    expect(puts()).toHaveLength(0)
  })

  it('shows a refusal beside the level before the save', async () => {
    m = await answering({ refused: 'provider_not_configured' })
    await ready()
    await choose('all')
    await settle(() => said('scope').includes(tor.rules.refused.noPlatform), 'the refusal')
    expect(box()).toBeNull()
  })
})

describe('the attachments set apart and back', () => {
  const apart = async () => {
    await click(byLabel(tor.rules.separate) as HTMLElement)
    await settle(() => line('assetsScope') !== null, "the attachments' levels")
  }

  it('drops the days typed for a level that was only tried', async () => {
    m = await storagePage()
    await ready()
    await apart()
    await choose('new', 1)
    await typeIn('assetsGrace', tor.rules.assetsDays, '45')
    await choose('suggest', 1)
    await choose('new', 1)
    expect((await inLine('assetsGrace', tor.rules.assetsDays)).value).toBe('30')
  })

  it('leaves nothing changed when they are joined again', async () => {
    m = await storagePage()
    await ready()
    await apart()
    await choose('all', 1)
    await typeIn('assetsGrace', tor.rules.assetsDays, '45')
    await click(byLabel(tor.rules.separate) as HTMLElement)
    await settle(() => saveBar() === null, 'nothing to save')
  })

  it('puts a refusal that only the save gave beside the part it is about', async () => {
    m = await storagePage()
    await ready()
    await apart()
    m.fx.data.admin.siteBucket.bucket = null
    await m.qc.invalidateQueries()
    await choose('all')
    await choose('off', 1)
    // The preview read before the site changed did not refuse; the save does, with a code and no more.
    m.fx.fail('PUT', RULES, 409, { code: 'conflict', message: 'raw words' })
    await savePage()
    await settle(() => said('assetsScope').includes(tor.rules.refused.noBucket), 'in the line of the attachments')
    expect(line('assetsScope')!.dataset.open).toBe('')
    expect(said('scope')).not.toContain(tor.rules.refused.noBucket)
  })

  const refusedOnSave = async () => {
    m = await storagePage()
    await ready()
    await choose('new')
    m.fx.fail('PUT', RULES, 409, { code: 'conflict', message: 'raw words' }, { times: 1 })
    await savePage()
    await settle(() => refused(), 'the refusal')
  }
  const refused = () => said('scope').includes(tor.rules.refused.noOwnPlace)

  it('takes the refusal of a save away with Discard', async () => {
    await refusedOnSave()
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    await settle(() => !refused(), 'the refusal gone')
  })

  it('takes the refusal of a save away once it is saved', async () => {
    await refusedOnSave()
    await savePage()
    await settle(() => saveBar() === null, 'saved')
    await settle(() => !refused(), 'the refusal gone')
  })

  it('draws no line between the days and the platform', async () => {
    m = await storagePage()
    await ready()
    await choose('new')
    await settle(() => line('require') !== null, 'the platform')
    expect(line('require')!.closest('[class*="divide-"]')).toBeNull()
  })

  it('names the two groups of what saving would do, with no prefix on a line', async () => {
    m = await storagePage()
    await ready()
    await apart()
    const counts = { stay: 0, own: 0, due: 2, released: 0, exempt: 0, people: 1, organizations: 0 }
    m.fx.reply('GET', '/api/admin/storage', {
      ...(m.fx.call('GET', '/api/admin/storage').body as object),
      preview: { refused: '', ...counts, assets: { ...counts, inHistory: 0 } },
    })
    await choose('all')
    await choose('all', 1)
    const box = () => document.querySelector('[data-slot="storage-preview"]')
    await settle(() => (box()?.querySelectorAll('h5').length ?? 0) === 2, 'both groups')
    expect([...box()!.querySelectorAll('h5')].map((h) => h.textContent)).toEqual([
      tor.rules.notesLabel,
      tor.rules.assetsLabel,
    ])
    expect(box()!.textContent).not.toContain(`${tor.rules.assetsLabel}：`)
  })
})

describe('the spaces list and the copy of each space', () => {
  const open = () =>
    mount(routes, {
      entries: ['/admin/spaces'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => void sharedSpace(d, 'owner', '团队空间'),
      },
    })
  // The space follows a remote now: its copy on the server is a partial clone.
  const connect = async (fx: FixtureServer, name: string) => {
    const id = fx.data.spaces.find((s) => s.info.name === name)!.info.id
    fx.data.admin.spaceExtra[id] = { storage: { cache: 'partial' } as never }
    return id
  }

  it("says why a space in use is not evicted, in the page's words and then the server's reason, once each", async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    await connect(m.fx, '团队空间')
    await m.qc.invalidateQueries({ queryKey: ['admin', 'spaces'] })
    await settle(
      () =>
        rowOf('团队空间').querySelector('[data-slot="space-cache"]')!.textContent!.includes(ts.spaces.caches.partial),
      'a partial clone',
    )
    m.fx.fail('POST', '/api/admin/spaces/:id/evict', 409, {
      code: 'busy',
      message: 'The space is not evicted: it has drafts.',
    })
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.evict))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the confirmation')
    await click(buttonIn(document.querySelector('[role="alertdialog"]'), ts.spaces.evictConfirm))
    const dialog = () => document.querySelector('[role="alertdialog"]')!.textContent ?? ''
    await settle(() => dialog().includes('it has drafts'), 'the reason')
    expect(dialog().split(ts.spaces.errors.busy)).toHaveLength(2)
    expect(dialog().split('it has drafts')).toHaveLength(2)
  })

  it('says what each copy is, keeps a local space out of eviction, and evicts one that follows a remote', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    expect(rowOf('团队空间').querySelector('[data-slot="space-cache"]')!.textContent).toContain(ts.spaces.caches.local)
    // A local space is the only copy of its pages: there is no way to evict it.
    await openMenu('团队空间')
    expect(menuItem(ts.spaces.evict).getAttribute('aria-disabled')).toBe('true')
    await press(document.activeElement ?? document, 'Escape')
    await settle(() => document.querySelectorAll('[role="menuitem"]').length === 0, 'the menu closed')
    await connect(m.fx, '团队空间')
    await m.qc.invalidateQueries({ queryKey: ['admin', 'spaces'] })
    await settle(
      () =>
        rowOf('团队空间').querySelector('[data-slot="space-cache"]')!.textContent!.includes(ts.spaces.caches.partial),
      'a partial clone',
    )
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.evict))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the confirmation')
    await click(buttonIn(document.querySelector('[role="alertdialog"]'), ts.spaces.evictConfirm))
    await settle(
      () =>
        rowOf('团队空间').querySelector('[data-slot="space-cache"]')!.textContent!.includes(ts.spaces.caches.evicted),
      'an evicted space',
    )
    expect(m.requests.some((r) => r.method === 'POST' && /\/admin\/spaces\/[^/]+\/evict$/.test(r.url))).toBe(true)
  })

  it('pins a space and leaves one out of the requirement, and filters by copy and by deadline', async () => {
    m = await open()
    await settle(() => rows().length === 2, 'the spaces')
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.pin))
    await settle(() => rowOf('团队空间').textContent!.includes(ts.spaces.pinned), 'the pin')
    await openMenu('团队空间')
    await click(menuItem(ts.spaces.exemptOn))
    await settle(() => rowOf('团队空间').textContent!.includes(ts.spaces.exempt), 'the exemption')
    // Require a remote of every space at once: the space that is not exempt is past its deadline (the server works
    // that out; here the personal space has the notice).
    const personal = m.fx.data.spaces[0].info.id
    m.fx.data.admin.spaceExtra[personal] = { storage: { remote: notice(true) } as never }
    await m.qc.invalidateQueries({ queryKey: ['admin', 'spaces'] })
    await settle(
      () =>
        text().includes(ts.spaces.deadline('', true).slice(-2)) || document.querySelector('.text-danger-text') !== null,
      'the deadline of the personal space',
    )
    await chooseChip('filter', ts.spaces.filterOverdue)
    await settle(() => rows().length === 1, 'only the overdue space')
    expect(rows()[0].textContent).not.toContain('团队空间')
    await chooseChip('filter', ts.spaces.caches.evicted)
    await settle(() => text().includes(ta.spaces.empty) || rows().length === 0, 'none evicted')
  })
})

describe('the notice of a space that needs a remote', () => {
  // The server tells each space what the policy asks of it: here the first space is asked, or it is not.
  const sceneOf = (remote: ReturnType<typeof notice> | null) => (d: FixtureData) => {
    d.spaces[0].info.storage = { cache: 'local', assets: 'space', remote }
  }
  const openSpace = (scene: (d: FixtureData) => void, path = '/s/default') =>
    mount(routes, { entries: [path], signIn: true, fixtures: { mode: 'accounts', data: scene } })

  it('shows the deadline in its grace period, and can be put away for the day', async () => {
    m = await openSpace(sceneOf(notice(false)))
    await settle(() => document.querySelector('[data-slot="storage-notice"]') !== null, 'the notice')
    const note = document.querySelector<HTMLElement>('[data-slot="storage-notice"]')!
    expect(note.dataset.overdue).toBe('false')
    // One sentence with the day (no time), and one button.
    const day = dayToCome(m.fx.data.spaces[0].info.storage!.remote!.deadline)
    expect(note.querySelector('[data-notice-text]')!.textContent).toBe(ts.notice.grace(day))
    expect(note.querySelector('a')).toBeNull()
    expect([...note.querySelectorAll('button')].map((b) => b.textContent)).toEqual([ts.notice.connect, ''])
    await click(note.querySelector(`button[aria-label="${ts.notice.dismiss}"]`))
    await settle(() => document.querySelector('[data-slot="storage-notice"]') === null, 'the notice put away')
  })

  it('says the space is read only once the deadline has passed, and cannot be put away', async () => {
    m = await openSpace(sceneOf(notice(true)))
    await settle(() => document.querySelector('[data-slot="storage-notice"]') !== null, 'the notice')
    const note = document.querySelector<HTMLElement>('[data-slot="storage-notice"]')!
    expect(note.dataset.overdue).toBe('true')
    expect(note.textContent).toBe(ts.notice.overdue + ts.notice.connect)
    // Nothing puts it away.
    expect(note.querySelector(`button[aria-label="${ts.notice.dismiss}"]`)).toBeNull()
  })

  it('shows nothing when the server asks nothing of the space', async () => {
    m = await openSpace(sceneOf(null))
    await settle(() => text().includes('the pages of the space'), 'the space')
    expect(document.querySelector('[data-slot="storage-notice"]')).toBeNull()
  })

  it('a member sees it too, without the way to connect', async () => {
    m = await openSpace((d) => {
      const shared = sharedSpace(d, 'viewer', '共享')
      shared.info.storage = { cache: 'local', assets: 'space', remote: notice(false) }
    }, '/s/01FSHARE1')
    await settle(() => document.querySelector('[data-slot="storage-notice"]') !== null, 'the notice')
    const note = document.querySelector<HTMLElement>('[data-slot="storage-notice"]')!
    const { deadline } = m.fx.data.spaces.find((s) => s.info.id === '01FSHARE1')!.info.storage!.remote!
    expect(note.textContent).toBe(ts.notice.graceAsk(dayToCome(deadline)))
    expect([...note.querySelectorAll('button')].map((b) => b.title)).toEqual([ts.notice.dismiss])
  })

  it('a member of a space that is read-only is sent to its owner, with nothing to press', async () => {
    m = await openSpace((d) => {
      const shared = sharedSpace(d, 'viewer', '共享')
      shared.info.storage = { cache: 'local', assets: 'space', remote: notice(true) }
    }, '/s/01FSHARE1')
    await settle(() => document.querySelector('[data-slot="storage-notice"]') !== null, 'the notice')
    const note = document.querySelector<HTMLElement>('[data-slot="storage-notice"]')!
    expect(note.textContent).toBe(ts.notice.overdueAsk)
    expect(note.querySelector('button')).toBeNull()
  })
})
