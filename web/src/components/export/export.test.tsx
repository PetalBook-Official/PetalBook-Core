// @vitest-environment jsdom
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { exportLimits, setExportBusy } from '@/api/fixtures/routes/exports'
import type { FixtureServer } from '@/api/fixtures/server'
import { ExportDialog } from '@/components/editor/ExportDialog'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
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
  exportLimits.files = 2000
})

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const choice = (label: string) => q<HTMLButtonElement>(`[data-choice="${label}"]`)!
const status = () => q('[data-slot="export-status"]')?.textContent ?? ''
const link = () => q<HTMLAnchorElement>('a[data-export-download]')
const plans = () => m!.requests.filter((r) => r.url.includes('/export/plan'))
const downloads = () => m!.requests.filter((r) => /\/export\?/.test(r.url))

describe('the export of the space, in its settings', () => {
  const routes = (
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>
  )
  const open = async (before?: (fx: FixtureServer) => void) => {
    m = await mount(routes, {
      entries: (fx) => (before?.(fx), ['/settings/general']),
      signIn: true,
      fixtures: { mode: 'accounts' },
    })
    await settle(
      () =>
        document.querySelector('#space-export-title') !== null || document.querySelector('#space-name-title') !== null,
      'the settings',
    )
  }

  it('asks for the plan, then offers a plain download link and never fetches the file itself', async () => {
    await open()
    await settle(() => choice(t.exporting.folderMarkdown) !== null, 'the export section')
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

  it('says in place that it is too large, with what comes later', async () => {
    await open()
    await settle(() => choice(t.exporting.folderMarkdown) !== null, 'the export section')
    exportLimits.files = 1
    await click(choice(t.exporting.folderMarkdown))
    const text = t.exporting.tooLarge(m!.fx.data.spaces[0].pages.length)
    await settle(() => status() === text, 'the message')
    expect(link()).toBeNull()
  })

  it('says it is busy, and that it is not allowed', async () => {
    await open()
    await settle(() => choice(t.exporting.folderSite) !== null, 'the export section')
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
    await settle(() => q('#space-name-title') !== null, 'the settings')
    expect(q('#space-export-title')).toBeNull()
    expect(q('[data-slot="export-choices"]')).toBeNull()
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
