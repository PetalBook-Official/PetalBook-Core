// @vitest-environment jsdom
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EXPORT_DAYS, exportLimits, setExportBusy, setExportRoom } from '@/api/fixtures/routes/exports'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { ExportDialog } from '@/components/editor/ExportDialog'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tmx } from '@/i18n/myExports'
import type { MyExport } from '@/api/types'
import { FolderList } from '@/pages/Lists'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// Exports: a page from its dialog, a folder from its menu, the space from its settings. Each asks for the plan first,
// says what is wrong in place, and offers the download as a plain link.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  setExportBusy(false)
  setExportRoom(true)
  exportLimits.files = 2000
})

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const choice = (label: string) => q<HTMLButtonElement>(`[data-choice="${label}"]`)!
const status = () => q('[data-slot="export-status"]')?.textContent ?? ''
const link = () => q<HTMLAnchorElement>('a[data-export-download]')
const plans = () => m!.requests.filter((r) => r.url.includes('/export/plan'))
const downloads = () => m!.requests.filter((r) => /\/export\?/.test(r.url))
const jobsMade = () => m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/exports'))
const apiText = (code: string) => apiErrorText(code, {})!
// An export of the person's as the fixture keeps it (the owner's id with it).
const rec = (owner: string, state: MyExport['state']): MyExport & { owner: string } => ({
  owner,
  id: `E-${state}`,
  state,
  kind: 'space',
  space: { id: 'default', name: 'Notes', open: true },
  folder: '',
  format: 'md',
  bytes: 0,
  created: '2026-12-01T08:00:00Z',
  expires: '2026-12-08T08:00:00Z',
  error: '',
  warnings: [],
  missing: 0,
})
const background = () => q<HTMLButtonElement>('[data-export-background]')
// The one button that makes the job: there is no second question.
const startBackground = () => click(background())
// The formats are in the dialog that the section's button opens.
async function openSpaceExport() {
  await settle(() => q('[data-export-space]') !== null, 'the export section')
  await click(q('[data-export-space]'))
  await settle(() => q('[data-slot="export-folder-dialog"]') !== null, 'the dialog')
}

describe('the export of the space, in its settings', () => {
  const routes = (
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>
  )
  const open = async (before?: (fx: FixtureServer) => void) => {
    m = await mount(routes, {
      entries: (fx) => (before?.(fx), ['/settings/import']),
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(
      () => document.querySelector('#space-export-title') !== null || document.querySelector('#import-title') !== null,
      'the settings',
    )
  }

  it('asks for the plan, then offers a plain download link and never fetches the file itself', async () => {
    await open()
    await openSpaceExport()
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => link() !== null, 'the download link')
    expect(plans().map((r) => r.url)).toEqual(['/api/spaces/default/export/plan?folder=&format=md'])
    const a = link()!
    expect(a.getAttribute('href')).toBe('/api/spaces/default/export?folder=&format=md')
    expect(a.hasAttribute('download')).toBe(true)
    expect(status()).toContain(t.exporting.download)
    expect(downloads()).toEqual([])
    // The other format replaces the answer.
    await click(choice(t.exporting.folderSite))
    await settle(() => link()?.getAttribute('href')?.endsWith('format=site') === true, 'the site link')
    expect(plans()).toHaveLength(2)
  })

  it('offers to prepare a too large export in the background, and makes the job only when asked', async () => {
    await open()
    await openSpaceExport()
    exportLimits.files = 1
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => background() !== null, 'the background button')
    expect(link()).toBeNull()
    expect(background()!.textContent).toBe(tmx.job.button)
    expect(status()).toContain(String(m!.fx.data.spaces[0].pages.length))
    expect(jobsMade()).toEqual([])
    // Said before the button: made in the background, and where it will be.
    expect(status()).toContain(tmx.job.where(EXPORT_DAYS))
    await click(background())
    expect(q('[role="alertdialog"]')).toBeNull()
    await settle(() => q('[data-slot="export-started"]') !== null, 'the status')
    expect(jobsMade()).toHaveLength(1)
    expect(JSON.parse(jobsMade()[0].body!)).toEqual({ folder: '', format: 'md' })
    expect(status()).toContain(tmx.job.started)
    const to = q<HTMLAnchorElement>('[data-slot="export-started"] a')!
    expect(to.getAttribute('href')).toBe('/settings/import#my-exports-heading')
    expect(to.textContent).toBe(tmx.job.open)
    expect(m!.fx.data.myExports).toHaveLength(1)
    expect(m!.fx.data.myExports[0]).toMatchObject({ state: 'queued', format: 'md', folder: '' })
  })

  it('asks for the folder and the format that were chosen', async () => {
    await open()
    await openSpaceExport()
    exportLimits.files = 1
    await click(choice(t.exporting.folderSite))
    await settle(() => background() !== null, 'the background button')
    await startBackground()
    await settle(() => jobsMade().length === 1, 'the job')
    expect(JSON.parse(jobsMade()[0].body!)).toEqual({ folder: '', format: 'site' })
  })

  it('says what is wrong when the job cannot be made: too many being made, too many kept, no room, not allowed', async () => {
    await open()
    await openSpaceExport()
    exportLimits.files = 1
    const tryIt = async (code: string, http: number, text: string, mine: boolean) => {
      m!.fx.fail('POST', '/api/spaces/default/exports', http, { code }, { times: 1 })
      await click(choice(t.exporting.folderMarkdown))
      await settle(() => background() !== null, 'the background button')
      await startBackground()
      await settle(() => q('[data-slot="export-status"] [role="alert"]') !== null, `the message for ${code}`)
      expect(status()).toContain(text)
      expect(q('[data-slot="export-status"] a[href="/settings/import#my-exports-heading"]') !== null).toBe(mine)
    }
    await tryIt('export_pending', 409, apiText('export_pending'), true)
    await tryIt('export_limit', 409, apiText('export_limit'), true)
    await tryIt('insufficient_storage', 507, apiText('insufficient_storage'), false)
    await tryIt('export_forbidden', 403, t.exporting.forbidden, false)
    expect(m!.fx.data.myExports).toHaveLength(0)
  })

  it('stops at two exports being made and five kept, as the server does', async () => {
    await open((fx) => {
      const me = fx.data.auth.users[0].id
      for (const state of ['queued', 'running'] as const) fx.data.myExports.push(rec(me, state))
    })
    await openSpaceExport()
    exportLimits.files = 1
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => background() !== null, 'the background button')
    await startBackground()
    await settle(() => status().includes(apiText('export_pending')), 'the message')
    expect(m!.fx.data.myExports).toHaveLength(2)
  })

  it('says there is no room on the server, not retrying by itself', async () => {
    await open()
    await openSpaceExport()
    exportLimits.files = 1
    setExportRoom(false)
    await click(choice(t.exporting.folderMarkdown))
    await settle(() => background() !== null, 'the background button')
    await startBackground()
    await settle(() => status().includes(apiText('insufficient_storage')), 'the message')
    expect(jobsMade()).toHaveLength(1)
  })

  it('says it is busy, and that it is not allowed', async () => {
    await open()
    await openSpaceExport()
    setExportBusy(true)
    await click(choice(t.exporting.folderSite))
    await settle(() => status() === t.exporting.busy, 'the busy message')
    setExportBusy(false)
    m!.fx.data.spaces[0].info.canExport = true
    // The server's refusal, as the plan call meets it.
    m!.fx.data.spaces[0].info.canExport = false
    await click(choice(t.exporting.folderSite))
    await settle(() => status() === t.exporting.forbidden, 'the forbidden message')
  })

  it('has no export section for someone who may not export', async () => {
    await open((fx) => {
      fx.data.spaces[0].info.canExport = false
    })
    await settle(() => q('#import-title') !== null, 'the settings')
    expect(q('#space-export-title')).toBeNull()
    expect(q('[data-slot="export-choices"]')).toBeNull()
  })

  it('has the export below the import, in one section', async () => {
    await open()
    await settle(() => q('#space-export-title') !== null, 'the export section')
    const a = q('#import-title')!
    const b = q('#space-export-title')!
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(q('[data-slot="settings-dialog"] header h2')!.textContent).toBe(t.settingsUi.sections.import)
  })

  it('is for a reader too: they export, and have no import (it writes pages)', async () => {
    await open((fx) => {
      fx.data.spaces[0].info.role = 'viewer'
      fx.data.spaces[0].info.permissions = ['read']
    })
    await settle(() => q('#space-export-title') !== null, 'the export section')
    expect(q('#import-title')).toBeNull()
    await openSpaceExport()
    expect(choice(t.exporting.folderMarkdown)).not.toBeNull()
  })
})

describe('the export of a folder, from its menu', () => {
  const shell = (
    <SidebarProvider>
      <QuickCaptureProvider>
        <Routes>
          <Route
            path="/s/:space/f/*"
            element={
              <FileOpsProvider>
                <FolderList />
              </FileOpsProvider>
            }
          />
        </Routes>
      </QuickCaptureProvider>
    </SidebarProvider>
  )
  const entry = (key: string) => q(`[data-file-key="${key}"]`)
  const items = () => [...document.querySelectorAll('[role="menuitem"]')]
  async function rightClick(key: string) {
    await settle(() => entry(key) !== null, 'the folder')
    await act(async () => {
      entry(key)!
        .querySelector('a')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }))
    })
    await settle(() => items().length > 0, 'the menu')
  }

  it('has "Export folder…", which offers Markdown and a site for that folder', async () => {
    m = await mount(shell, { fixtures: true, entries: ['/s/default/f'] })
    await rightClick('f:随笔')
    const item = items().find((e) => e.textContent?.trim() === t.exporting.folderMenu)
    expect(item).toBeDefined()
    await click(item)
    await settle(() => q('[data-slot="export-folder-dialog"]') !== null, 'the dialog')
    expect(q('[data-slot="dialog-title"]')?.textContent).toBe(t.exporting.folderTitle('随笔'))
    await click(choice(t.exporting.folderSite))
    await settle(() => link() !== null, 'the link')
    expect(link()!.getAttribute('href')).toBe('/api/spaces/default/export?folder=%E9%9A%8F%E7%AC%94&format=site')
    expect(plans()[0].url).toContain('folder=%E9%9A%8F%E7%AC%94&format=site')
  })

  it('is not in the menu for someone who may not export, and not on a page', async () => {
    m = await mount(shell, {
      fixtures: true,
      entries: (fx) => ((fx.data.spaces[0].info.canExport = false), ['/s/default/f']),
    })
    await rightClick('f:随笔')
    expect(items().map((e) => e.textContent?.trim())).not.toContain(t.exporting.folderMenu)
  })
})

describe('the export of a page, in its dialog', () => {
  const dialog = <ExportDialog page="01PAGE" onPrint={() => {}} onClose={() => {}} />
  it('offers Markdown, HTML and print', async () => {
    m = await mount(dialog, { fixtures: true })
    await settle(() => choice(t.exporting.markdown) !== null, 'the choices')
    expect(choice(t.exporting.markdown)).not.toBeNull()
    expect(choice(t.exporting.html)).not.toBeNull()
    expect(choice(t.exporting.print)).not.toBeNull()
  })

  // `print` is a function in a phone app's web view too, and does nothing there.
  it("offers print in a phone's app only where the shell prints", async () => {
    const shell = installFakeShell({ platform: 'android', calls: [] })
    let printing: FakeShell | undefined
    try {
      m = await mount(dialog, { fixtures: true })
      await settle(() => choice(t.exporting.markdown) !== null, 'the choices')
      expect(choice(t.exporting.print)).toBeNull()
      await m.unmount()
      m = undefined
      shell.remove()
      printing = installFakeShell({ platform: 'android', calls: ['page.print'] })
      m = await mount(dialog, { fixtures: true })
      await settle(() => choice(t.exporting.print) !== null, 'print')
    } finally {
      shell.remove()
      printing?.remove()
    }
  })

  it('never offers the background for a page: it says it is too large and stops', async () => {
    // The fixture's ids are the same on every run: this server only says which page is the first.
    const id = createFixtureServer({ mode: 'accounts' }).data.spaces[0].pages[0].id
    m = await mount(<ExportDialog page={id} onPrint={() => {}} onClose={() => {}} />, {
      fixtures: { mode: 'accounts' },
      signIn: true,
    })
    await settle(() => choice(t.exporting.markdown) !== null, 'the choices')
    exportLimits.files = 0
    await click(choice(t.exporting.markdown))
    await settle(() => status().includes(t.exporting.tooLarge(1)), 'the message')
    expect(background()).toBeNull()
    expect(link()).toBeNull()
  })

  it('shows only print when exports are not allowed', async () => {
    m = await mount(dialog, { fixtures: true, entries: (fx) => ((fx.data.spaces[0].info.canExport = false), ['/']) })
    await settle(() => choice(t.exporting.print) !== null, 'the choices')
    expect(choice(t.exporting.markdown)).toBeNull()
    expect(choice(t.exporting.html)).toBeNull()
    expect(choice(t.exporting.print)).not.toBeNull()
  })

  it('shows what the plan call says went wrong, for a page that is not there', async () => {
    m = await mount(dialog, { fixtures: true })
    await settle(() => choice(t.exporting.markdown) !== null, 'the choices')
    await click(choice(t.exporting.markdown))
    await settle(() => status() !== '' && !status().includes(t.exporting.planning), 'the problem')
    expect(link()).toBeNull()
    expect(status()).toContain(t.exporting.failed)
  })
})
