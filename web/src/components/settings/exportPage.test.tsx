// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { exportLimits } from '@/api/fixtures/routes/exports'
import type { MyExport } from '@/api/types'
import { t } from '@/i18n'
import { tda } from '@/i18n/deleteAccount'
import { tmx } from '@/i18n/myExports'
import { myExportsEn } from '@/i18n/myExports/en-US'
import { myExportsZhCN } from '@/i18n/myExports/zh-CN'
import { formatBytes } from '@/lib/bytes'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { expectTapArea } from '@/testing/touch'
import SettingsRoute from './SettingsRoute'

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
  ...over,
})
const account = (state: MyExport['state']) =>
  made(state, { id: `A-${state}`, kind: 'account', format: 'account', space: { id: '', name: '', open: false } })

function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname + l.hash}</div>
}
async function open(
  path: string,
  opts: { rows?: MyExport[]; scene?: (d: FixtureData) => void; mode?: 'accounts' | 'single' } = {},
) {
  const mode = opts.mode ?? 'accounts'
  m = await mount(
    <>
      <Where />
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </>,
    {
      entries: [path],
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

describe('the one page', () => {
  it('has the import, the export of the space and my exports, in that order', async () => {
    await open('/settings/import')
    await settle(() => q('#my-exports-heading') !== null && q('#space-export-title') !== null, 'the page')
    expect(before('#import-title', '#space-export-title')).toBe(true)
    expect(before('#space-export-title', '#my-exports-heading')).toBe(true)
    expect(document.body.textContent).toContain(tmx.description(undefined))
    expect(q('[data-slot="account-data"]')).toBeNull()
    expect(navGroup(t.settingsUi.groups.space)!.textContent).toContain(t.settingsUi.sections.import)
  })

  it('says in both languages that the list is of every space', () => {
    expect(myExportsZhCN.description(undefined)).toContain('所有空间')
    expect(myExportsEn.description(undefined)).toContain('every space')
    expect(myExportsZhCN.description(9)).toContain('9')
    expect(myExportsEn.description(9)).toContain('9 days')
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

  it('has no my exports on a server of one person, and asks for none', async () => {
    await open('/settings/import', { mode: 'single' })
    await settle(() => q('#space-export-title') !== null, 'the page')
    expect(q('#my-exports-heading')).toBeNull()
    expect(lists()).toEqual([])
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

  it('is not mentioned while it takes no room', async () => {
    await open('/settings/import', { rows: [made('ready'), account('queued')] })
    await listed()
    expect(q('[data-export="A-queued"]')).toBeNull()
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
    await settle(() => q('[data-delete-account-export]') !== null, 'the section')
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
    expect(section.textContent).toContain(t.exporting.spaceHelp)
    expect(opener().textContent).toContain(t.exporting.spaceOpen)
    expect(opener().className).not.toContain('bg-primary')
    expectTapArea(opener())
    expect(section.querySelectorAll('button')).toHaveLength(1)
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
    expect(box()!.textContent).toContain(tmx.job.where(undefined))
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

  it('says for how long it is kept when the server says, in the list and before the button', async () => {
    await open('/settings/import', {
      scene: () => undefined,
    })
    await listed()
    m!.fx.reply('GET', '/api/exports', {
      items: [],
      limits: { active: 2, kept: 5, bytes: 1, usedBytes: 0, usedKept: 0, accountNextAllowed: '', days: 9 },
    })
    await m!.qc.invalidateQueries({ queryKey: ['exports', 'mine'] })
    await settle(() => document.body.textContent!.includes(tmx.description(9)), 'the days in the description')
    exportLimits.files = 1
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => !!box()?.textContent?.includes(tmx.job.where(9)), 'the days before the button')
  })

  it('is reached by the address a zip gives, without opening the dialog', async () => {
    await open('/settings/import?space=default#space-export-title')
    await settle(() => scrolled.includes('space-export-title'), 'the export section to be shown')
    expect(box()).toBeNull()
    expect(plans()).toEqual([])
  })
})
