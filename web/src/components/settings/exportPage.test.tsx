// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Link, Route, Routes, useLocation, type InitialEntry } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { EXPORT_DAYS, exportLimits } from '@/api/fixtures/routes/exports'
import type { MyExport } from '@/api/types'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tda } from '@/i18n/deleteAccount'
import { tmx } from '@/i18n/myExports'
import { myExportsEn } from '@/i18n/myExports/en-US'
import { myExportsZhCN } from '@/i18n/myExports/zh-CN'
import { formatBytes } from '@/lib/bytes'
import { click, installDomShims, mount, settle, type FxMounted, openHelp } from '@/testing/harness'
import { expectTapArea } from '@/testing/touch'
import { ACCOUNT_DATA_PATH } from './sections'
import SettingsRoute from './SettingsRoute'
import { useSettingsLink } from './useSettings'

// One page for exports (Settings, Import & export): the import, the export of the space behind one button and a dialog,
// and the person's exports from every space. The copy of the account data is on Profile.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
const realScroll = Element.prototype.scrollIntoView
let scrolled: string[] = []
beforeEach(() => {
  scrolled = []
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.id)
  }
})
afterEach(async () => {
  Element.prototype.scrollIntoView = realScroll
  await m?.unmount()
  m = undefined
  exportLimits.files = 2000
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
  bytes: 2048,
  created: iso(Date.now() - DAY),
  expires: iso(Date.now() + 3 * DAY),
  error: '',
  warnings: [],
  missing: 0,
  ...over,
})
const account = (state: MyExport['state']) =>
  made(state, { id: `A-${state}`, kind: 'account', format: 'account', space: { id: '', name: '', open: false } })

// A page of the app with a link into the settings.
function Outside() {
  return (
    <Link to={ACCOUNT_DATA_PATH} {...useSettingsLink()} data-outside>
      the account data
    </Link>
  )
}
function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname + l.hash}</div>
}
async function open(
  path: string | InitialEntry[],
  opts: {
    rows?: MyExport[]
    scene?: (d: FixtureData) => void
    mode?: 'accounts' | 'single'
    delay?: (method: string, url: string) => number | Promise<unknown>
  } = {},
) {
  const mode = opts.mode ?? 'accounts'
  m = await mount(
    <>
      <Where />
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
        <Route path="*" element={<Outside />} />
      </Routes>
    </>,
    {
      entries: typeof path === 'string' ? [path] : path,
      index: typeof path === 'string' ? undefined : path.length - 1,
      delay: opts.delay,
      signIn: mode === 'accounts',
      fixtures: {
        mode,
        data: (d) => {
          for (const r of opts.rows ?? []) d.myExports.push({ ...r, owner: d.auth.users[0]!.id })
          opts.scene?.(d)
        },
      },
    },
  )
}
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const where = () => q('[data-testid="where"]')!.textContent
const heading = () => q('[data-slot="settings-dialog"] header h2')?.textContent
const before = (a: string, b: string) => !!(q(a)!.compareDocumentPosition(q(b)!) & Node.DOCUMENT_POSITION_FOLLOWING)
const navGroup = (name: string) => q(`nav [role="group"][aria-label="${name}"]`)
const opener = () => q<HTMLButtonElement>('[data-export-space]')!
const box = () => q('[data-slot="export-folder-dialog"]')
const choice = (label: string) => q<HTMLButtonElement>(`[data-choice="${label}"]`)!
const plans = () => m!.requests.filter((r) => r.url.includes('/export/plan'))
const jobs = () => m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/exports'))
const lists = () => m!.requests.filter((r) => r.url === '/api/exports')
const listed = async () => {
  await settle(() => q('[data-export], [data-slot="exports-empty"]') !== null, 'the list')
}
const closeBox = async () => {
  await click(box()!.querySelector<HTMLElement>('[data-slot="dialog-close"]'))
  await settle(() => box() === null, 'the dialog to close')
}

// Delete account is one row of Profile; its export link is behind the press.
async function openDeletion() {
  await settle(() => q('[data-delete-account-row]') !== null, 'Profile')
  if (!q('[data-delete-account-export]')) await click(q('[data-delete-account-row]'))
  await settle(() => q('[data-delete-account-export]') !== null, 'the section')
}

describe('the one page', () => {
  it('has the import, the export of the space and my exports, in that order', async () => {
    await open('/settings/import')
    await settle(() => q('#my-exports-heading') !== null && q('#space-export-title') !== null, 'the page')
    expect(before('#import-title', '#space-export-title')).toBe(true)
    expect(before('#space-export-title', '#my-exports-heading')).toBe(true)
    expect(document.body.textContent).toContain(tmx.description)
    expect(q('[data-slot="account-data"]')).toBeNull()
    expect(navGroup(t.settingsUi.groups.space)!.textContent).toContain(t.settingsUi.sections.import)
  })

  it('says in both languages that the list is of every space', () => {
    expect(myExportsZhCN.description).toContain('所有空间')
    expect(myExportsEn.description).toContain('every space')
  })

  for (const [name, path] of [
    ['the old address of My data', '/settings/data'],
    ['the address of my exports', '/settings/import#my-exports-heading'],
  ] as const)
    it(`is opened at my exports by ${name}`, async () => {
      await open(path)
      await settle(() => scrolled.includes('my-exports-heading'), 'my exports to be shown')
      expect(where()).toBe('/settings/import#my-exports-heading')
      expect(heading()).toBe(t.settingsUi.sections.import)
    })

  for (const [name, scene] of [
    ['with no space at all', (d: FixtureData) => void (d.spaces.length = 0)],
    [
      'with a space that can be neither written nor exported',
      (d: FixtureData) => {
        d.spaces.length = 1
        d.spaces[0].info.role = 'viewer'
        d.spaces[0].info.permissions = ['read']
        d.spaces[0].info.canExport = false
      },
    ],
  ] as const)
    it(`is my exports alone, under the account, ${name}`, async () => {
      await open('/settings/data', { scene, rows: [made('ready')] })
      await listed()
      expect(where()).toBe('/settings/import#my-exports-heading')
      expect(q('#import-title')).toBeNull()
      expect(q('#space-export-title')).toBeNull()
      expect(navGroup(t.settingsUi.groups.account)!.textContent).toContain(t.settingsUi.sections.import)
      expect(navGroup(t.settingsUi.groups.space)?.textContent ?? '').not.toContain(t.settingsUi.sections.import)
    })

  it('is not listed under the account while the spaces are still being read', async () => {
    let release = () => undefined as void
    const held = new Promise<void>((r) => (release = r))
    await open('/settings/import', { delay: (_method, url) => (url === '/api/spaces' ? held : 0) })
    const account = () => navGroup(t.settingsUi.groups.account)?.textContent ?? ''
    await settle(() => account().includes(t.settingsUi.sections.organizations), 'the navigation')
    expect(account()).not.toContain(t.settingsUi.sections.import)
    release()
    await settle(
      () => !!navGroup(t.settingsUi.groups.space)?.textContent?.includes(t.settingsUi.sections.import),
      'the section under the space',
    )
    expect(account()).not.toContain(t.settingsUi.sections.import)
  })

  it('has no my exports on a server of one person, and asks for none', async () => {
    await open('/settings/import', { mode: 'single' })
    await settle(() => q('#space-export-title') !== null, 'the page')
    expect(q('#my-exports-heading')).toBeNull()
    expect(lists()).toEqual([])
  })
})

describe('the part an address names', () => {
  // What watches the size of an element, so a test can say that it changed.
  let real: typeof ResizeObserver
  let watched: { el: Element; by: ResizeObserver; tell: () => void }[] = []
  beforeEach(() => {
    watched = []
    real = window.ResizeObserver
    window.ResizeObserver = class {
      private readonly run: ResizeObserverCallback
      constructor(run: ResizeObserverCallback) {
        this.run = run
      }
      observe(el: Element) {
        watched.push({ el, by: this, tell: () => this.run([], this) })
      }
      unobserve() {}
      disconnect() {
        watched = watched.filter((w) => w.by !== this)
      }
    }
  })
  afterEach(() => {
    window.ResizeObserver = real
  })
  const grow = () =>
    act(async () => {
      const heading = q('#my-exports-heading, #space-export-title')
      for (const w of watched) if (w.el.contains(heading) && w.el.closest('[data-slot="settings-dialog"]')) w.tell()
    })
  const times = (id: string) => scrolled.filter((s) => s === id).length

  for (const [path, id] of [
    ['/settings/data', 'my-exports-heading'],
    ['/settings/import?space=default#space-export-title', 'space-export-title'],
  ] as const)
    it(`is shown again as the page fills in, until the person scrolls: ${path}`, async () => {
      await open(path, { rows: [made('ready')] })
      await settle(() => times(id) > 0, 'the part to be shown')
      await listed()
      const first = times(id)
      await grow()
      expect(times(id)).toBe(first + 1)
      await act(async () => {
        q(`#${id}`)!.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
      })
      await grow()
      expect(times(id)).toBe(first + 1)
    })

  it('is shown again by a second press of the link to it', async () => {
    await open('/settings/profile')
    await openDeletion()
    await click(q('[data-delete-account-export]'))
    await settle(() => times('account-data-heading') === 1, 'the part to be shown')
    await click(q('[data-delete-account-export]'))
    await settle(() => times('account-data-heading') === 2, 'the part to be shown again')
  })
})

describe('closing the settings after a link into them', () => {
  const close = async () => {
    await click(q('[data-slot="settings-close"]'))
    await settle(() => q('[data-slot="settings-dialog"]') === null, 'the settings to close')
  }

  it('returns to the page the link was on', async () => {
    await open(['/s/default/', '/s/default/p/one?x=1'])
    await click(q('[data-outside]'))
    await settle(() => q('#account-data-heading') !== null, 'the account data')
    await close()
    expect(where()).toBe('/s/default/p/one')
  })

  it('returns to where the settings were opened, whatever link was followed in them', async () => {
    const from = '/s/default/p/one'
    await open([from, { pathname: '/settings/import', state: { from } }], { rows: [account('ready')] })
    await listed()
    await click(q('[data-slot="exports-limits"] a'))
    await openDeletion()
    await click(q('[data-delete-account-export]'))
    await close()
    expect(where()).toBe(from)
  })
})

describe('the account data among my exports', () => {
  it('is not listed, and the limits line says it is counted and leads to it', async () => {
    await open('/settings/import', { rows: [made('ready'), account('ready')] })
    await listed()
    expect(q('[data-export="A-ready"]')).toBeNull()
    const limits = q('[data-slot="exports-limits"]')!
    expect(limits.textContent).toContain(tmx.limits(2, 5, formatBytes(4096), formatBytes(2 * 1024 ** 3)))
    expect(limits.textContent).toContain(tmx.accountKept(formatBytes(2048)))
    expect(limits.querySelector('a')!.getAttribute('href')).toBe('/settings/profile#account-data-heading')
  })

  it('keeps the limits line when it is the only one kept', async () => {
    await open('/settings/import', { rows: [account('ready')] })
    await listed()
    expect(q('[data-slot="exports-empty"]')!.textContent).toBe(tmx.empty)
    expect(q('[data-slot="exports-limits"]')!.textContent).toContain(tmx.accountKept(formatBytes(2048)))
  })

  for (const state of ['queued', 'running'] as const)
    it(`is mentioned, with the way to it, while it is ${state}: it takes a place among those being made`, async () => {
      await open('/settings/import', { rows: [account(state)] })
      await listed()
      expect(q(`[data-export="A-${state}"]`)).toBeNull()
      expect(q('[data-slot="exports-empty"]')).not.toBeNull()
      const limits = q('[data-slot="exports-limits"]')!
      expect(limits.textContent).toContain(tmx.accountActive)
      expect(limits.querySelector('a')!.getAttribute('href')).toBe('/settings/profile#account-data-heading')
    })

  for (const state of ['failed', 'expired'] as const)
    it(`is not mentioned once ${state}: it takes neither a place nor room`, async () => {
      await open('/settings/import', { rows: [made('ready'), account(state)] })
      await listed()
      expect(q('[data-slot="exports-limits"]')).not.toBeNull()
      expect(q('[data-slot="exports-limits"] a')).toBeNull()
    })

  it('is on Profile, directly above Delete account, with its state, download and delete', async () => {
    await open('/settings/profile', { rows: [account('ready'), made('ready')] })
    await settle(() => q('[data-export="A-ready"]') !== null, 'the account data')
    expect(q('[data-export="E-ready"]')).toBeNull()
    const part = q('[data-slot="account-data"]')!
    expect(part.nextElementSibling!.querySelector('#delete-account-heading')).not.toBeNull()
    expect(part.querySelector('a[download]')!.getAttribute('href')).toBe('/api/exports/A-ready/download')
    expect(part.querySelector('[data-export-remove]')).not.toBeNull()
  })

  it('is where Delete account sends the person to export first', async () => {
    await open('/settings/profile')
    await openDeletion()
    const a = q<HTMLAnchorElement>('[data-delete-account-export]')!
    expect(a.textContent).toContain(tda.exportFirst)
    expect(a.getAttribute('href')).toBe('/settings/profile#account-data-heading')
    await click(a)
    await settle(() => scrolled.includes('account-data-heading'), 'the account data to be shown')
  })
})

describe('the export of the space', () => {
  const start = async (rows: MyExport[] = []) => {
    await open('/settings/import', { rows })
    await settle(() => opener() !== null, 'the button')
    await listed()
  }

  it('is one line and one ordinary button: nothing is picked or asked for on the page', async () => {
    await start()
    const section = q('#space-export-title')!.closest('section')!
    expect(await openHelp(section)).toContain(t.exporting.spaceHelp)
    expect(opener().textContent).toContain(t.exporting.spaceOpen)
    expect(opener().className).not.toContain('bg-primary')
    expectTapArea(opener())
    expect(section.querySelectorAll('button:not([data-slot="help-popover"])')).toHaveLength(1)
    expect(q('[data-choice]')).toBeNull()
    expect(box()).toBeNull()
    expect(plans()).toEqual([])
    expect(jobs()).toEqual([])
  })

  it('asks for nothing until a format is picked, and makes nothing when closed', async () => {
    await start()
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    expect(choice(t.exporting.folderMarkdown)).not.toBeNull()
    expect(plans()).toEqual([])
    await closeBox()
    expect(plans()).toEqual([])
    await click(opener())
    await settle(() => box() !== null, 'the dialog again')
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => q('a[data-export-download]') !== null, 'the download link')
    // How many files it will hold, before the download is pressed.
    expect(box()!.textContent).toContain(String(m!.fx.data.spaces[0].pages.length))
    await closeBox()
    expect(jobs()).toEqual([])
    expect(m!.requests.filter((r) => /\/export\?/.test(r.url))).toEqual([])
  })

  it('says where a large one will be before the one button that makes it, with no second question', async () => {
    await start()
    exportLimits.files = 1
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    await click(choice(t.exporting.folderSite))
    await settle(() => q('[data-export-background]') !== null, 'the background button')
    expect(box()!.textContent).toContain(tmx.job.where(EXPORT_DAYS))
    expect(jobs()).toEqual([])
    await closeBox()
    expect(jobs()).toEqual([])
    await click(opener())
    await settle(() => box() !== null, 'the dialog again')
    await click(choice(t.exporting.folderSite))
    await settle(() => q('[data-export-background]') !== null, 'the background button')
    await click(q('[data-export-background]'))
    await settle(() => q('[data-slot="export-started"]') !== null, 'the status')
    expect(q('[role="alertdialog"]')).toBeNull()
    expect(jobs()).toHaveLength(1)
    // The list on the same page has it.
    await settle(() => q('[data-export]') !== null, 'the row')
    await click(q('[data-slot="export-started"] a'))
    await settle(() => box() === null && where() === '/settings/import#my-exports-heading', 'my exports')
  })

  it('says only that the file is deleted when it expires, where the server gives no number of days', async () => {
    await start()
    m!.fx.reply('GET', '/api/spaces/default/export/plan', {
      mode: 'job',
      files: 5000,
      bytes: 1024,
      type: 'application/zip',
    })
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => q('[data-export-background]') !== null, 'the background button')
    expect(box()!.textContent).toContain(tmx.job.where(undefined))
  })

  it('tells a person who closed the dialog that the server refused the export', async () => {
    let answer = () => undefined as void
    const held = new Promise<void>((r) => (answer = r))
    await open('/settings/import', {
      rows: [made('queued'), account('queued')],
      delay: (method, url) => (method === 'POST' && url.endsWith('/exports') ? held : 0),
    })
    await settle(() => opener() !== null, 'the button')
    await listed()
    exportLimits.files = 1
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => q('[data-export-background]') !== null, 'the background button')
    await click(q('[data-export-background]'))
    await closeBox()
    expect(q('[data-sonner-toast]')).toBeNull()
    answer()
    await settle(() => q('[data-sonner-toast]') !== null, 'the refusal')
    expect(q('[data-sonner-toast]')!.textContent).toContain(apiErrorText('export_pending', {}))
  })

  it('keeps the title of the dialog clear of its close button', async () => {
    await start()
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    expect(box()!.querySelector('[data-slot="dialog-title"]')!.className).toContain('pr-8')
  })

  it('is reached by the address a zip gives, without opening the dialog', async () => {
    await open('/settings/import?space=default#space-export-title')
    await settle(() => scrolled.includes('space-export-title'), 'the export section to be shown')
    expect(box()).toBeNull()
    expect(plans()).toEqual([])
  })
})
