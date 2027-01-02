// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { FileOpsProvider } from '@/components/files/FileOps'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { FolderList } from '@/pages/Lists'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { tu } from '@/i18n/usage'
import { tmo } from '@/i18n/moderation'
import { onButton } from '@/i18n/menuWords'
import { byLabel, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { sharedSpace, type SpaceData } from '@/api/fixtures/data/model'
import type { SpaceReadOnly } from '@/api/types'
import { addPage } from '@/testing/adminScene'
import { expectCompactHit } from '@/testing/touch'

// A space that is read only because a quota it counts toward is over (docs/api.md, "Read-only over a quota"): a bar says
// which quota and whose, pages open read only, nothing that the server would refuse is offered, and what still works
// (deleting, a draft that was being typed) is there.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const SHARED = '01FSHARE1'
const over: SpaceReadOnly = { quota: 'bytes', scope: 'person', limit: 1000, used: 1500 }
const overSpace = (d: Parameters<typeof sharedSpace>[0], quota: SpaceReadOnly | null = over): SpaceData => {
  const s = sharedSpace(d, 'owner')
  s.info.readOnly = quota
  return s
}
const writes = () => m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login')
const text = () => document.body.textContent ?? ''

const shell = (
  <SidebarProvider>
    <QuickCaptureProvider>
      <Routes>
        <Route
          path="/s/:space"
          element={
            <FileOpsProvider>
              <AppSidebar />
              <SpaceGate />
            </FileOpsProvider>
          }
        >
          <Route path="f/*" element={<FolderList />} />
        </Route>
      </Routes>
    </QuickCaptureProvider>
  </SidebarProvider>
)

describe('the bar and the file list of a space that is read only', () => {
  async function openList(quota: SpaceReadOnly | null = over) {
    m = await mount(shell, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void addPage(overSpace(d, quota), '共享页', '正文\n') },
      entries: [`/s/${SHARED}/f`],
    })
    await settle(() => document.querySelector('[data-file-key]') !== null, 'the list')
  }

  it('says which quota, whose, and the ways out, above the pages', async () => {
    await openList()
    const bar = document.querySelector('[data-slot="readonly-bar"]')!
    expect(bar).not.toBeNull()
    expect(bar.getAttribute('data-quota')).toBe('bytes')
    expect(bar.getAttribute('data-scope')).toBe('person')
    expect(bar.textContent).toContain(tu.readOnly.title('bytes', 'person'))
    // The numbers and the ways out are one press away, each in words; the person manages the space, so the move to
    // their own storage has its link.
    expect(document.querySelector('[data-slot="popover-content"]')).toBeNull()
    expect(bar.textContent).not.toContain('1.5 KB')
    const press = bar.querySelector('button[aria-expanded="false"]')!
    await click(press)
    const popup = () => document.querySelector<HTMLElement>('[data-slot="popover-content"]')!
    await settle(() => popup() !== null, 'the ways out')
    expect(popup().textContent).toContain('1.5 KB')
    const ways = [...popup().querySelectorAll('li')].map((li) => li.textContent)
    expect(ways).toHaveLength(3)
    expect(ways[0]).toContain(tu.readOnly.free('bytes'))
    // Every target is a finger's size on a touch screen.
    expect(press.className).toContain('touch-hit')
    expectCompactHit(popup().querySelector('li button')!)
  })

  it('names the organization when its total is over, and shows nothing when no quota is', async () => {
    await openList({ quota: 'pages', scope: 'tenant', limit: 100, used: 120 })
    expect(document.querySelector('[data-slot="readonly-bar"]')?.textContent).toContain(
      tu.readOnly.title('pages', 'tenant'),
    )
    await m!.unmount()
    m = undefined
    await openList(null)
    expect(document.querySelector('[data-slot="readonly-bar"]')).toBeNull()
  })

  it('offers nothing that would be refused, and still lets the pages be selected to delete', async () => {
    await openList()
    expect(byLabel(t.list.newPage)).toBeNull()
    expect(byLabel(onButton(t.manage.newFolder))).toBeNull()
    expect(byLabel(t.nav.newFolder)).toBeNull()
    expect(document.querySelector(`a[aria-label="${onButton(t.nav.import)}"]`)).toBeNull()
    expect(document.querySelector('[data-pick]')).toBeNull()
    // Deleting is the way out: selecting is there.
    expect(document.querySelector('input[type="checkbox"]')).not.toBeNull()
    expect(writes()).toEqual([])
  })

  it('the right-click menu of a page has Delete and no Move', async () => {
    await openList()
    const row = document.querySelector('[data-file-key]')!
    await act(async () => {
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    })
    await settle(() => document.querySelector('[data-slot="context-menu-content"]') !== null, 'the menu')
    const items = [...document.querySelectorAll('[data-slot="context-menu-item"]')].map((e) => e.textContent?.trim())
    expect(items).toContain(t.manage.delete)
    expect(items).not.toContain(t.manage.move)
    expect(items).not.toContain(t.manage.rename)
  })
})

describe('the page editor of a space that is read only', () => {
  async function openPage(draft = false) {
    let pageId = ''
    m = await mount(null, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          const s = overSpace(d)
          pageId = addPage(s, '共享页', '正文')
          if (draft) {
            s.drafts[pageId] = {
              version: 'v1',
              baseRev: 'r0',
              meta: { id: pageId, title: '共享页', created: '2026-11-20' },
              body: '写到一半\n',
              updated: Date.now(),
              first: Date.now(),
            }
          }
        },
      },
      entries: () => [`/s/${SHARED}/p/${pageId}`],
      routes: [
        {
          path: '/s/:space/p/:id',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <PageEditor />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
      ],
    })
    await settle(() => document.querySelector('.pb-prose') !== null && text().includes('共享页'), 'the editor')
  }
  const body = () => document.querySelector<HTMLElement>('.pb-prose')!
  const menuLabels = async () => {
    await click(byLabel(t.editor.more))
    await settle(() => document.querySelectorAll('[role="option"]').length > 0, 'the page menu')
    return [...document.querySelectorAll('[role="option"]')].map((e) => e.textContent?.trim())
  }

  it('opens a page with no draft read only: no typing, no version, nothing that writes in the menu but the delete', async () => {
    await openPage()
    expect(body().getAttribute('contenteditable')).toBe('false')
    expect(byLabel(t.editor.saveVersion)).toBeNull()
    expect(await menuLabels()).toEqual([tsh.share, t.history.open, tmo.report.page, t.editor.delete])
    expect(writes()).toEqual([])
  })

  it('keeps a draft that was being typed: it can be typed in and stored, and no version can be saved', async () => {
    await openPage(true)
    await settle(() => text().includes('写到一半'), 'the draft')
    expect(body().getAttribute('contenteditable')).toBe('true')
    expect(byLabel(t.editor.saveVersion)).toBeNull()
    const labels = await menuLabels()
    expect(labels).toContain(t.editor.delete)
    expect(labels).not.toContain(t.editor.move)
    expect(labels).not.toContain(t.editor.saveVersion)
    // Nothing is committed on its own, and Ctrl+S saves no version either.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))
    expect(writes().filter((r) => r.url.endsWith('/commit'))).toEqual([])
  })
})
