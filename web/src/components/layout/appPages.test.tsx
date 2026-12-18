// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, lazy, Suspense, useEffect, useState } from 'react'
import { Link, useLocation, type InitialEntry, type RouteObject } from 'react-router'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useOpenSettings } from '@/components/settings/useSettings'
import PageEditor from '@/pages/PageEditor'
import { bodyEl, editorOf } from '@/components/editor/editorPageKit'
import { t } from '@/i18n'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { click, installDomShims, locationText, mount, press, settle, type FxMounted } from '@/testing/harness'
import { AppPages } from './AppPages'

// Settings is a dialog over the page it was opened from: that page stays drawn and mounted behind it, never an empty
// main area, and closing finds it as it was left.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  counts.mounts = 0
  counts.effects = 0
})

// What the page behind did: how many times it was made, and how many times its effect on the location ran.
const counts = { mounts: 0, effects: 0 }

function Recent() {
  useDocumentTitle(`Recent · ${t.appName}`)
  const [note, setNote] = useState('')
  const openSettings = useOpenSettings()
  const location = useLocation()
  useEffect(() => {
    counts.mounts++
  }, [])
  useEffect(() => {
    counts.effects++
  }, [location])
  return (
    <main>
      <h1>The recent pages</h1>
      <input aria-label="note" value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" onClick={() => openSettings('preferences')}>
        open settings
      </button>
      <Link to="/settings/security">to security</Link>
    </main>
  )
}
const Home = () => <h1>The home of the space</h1>

// The dialog's chunk takes a moment to arrive, as it does on a slow connection.
const Dialog = lazy(async () => {
  await new Promise((r) => setTimeout(r, 150))
  return import('@/components/settings/SettingsRoute')
})
const pages: RouteObject[] = [
  { path: 's/:space/recent', element: <Recent /> },
  { path: 's/:space', element: <Home /> },
  { path: '*', element: <h1>elsewhere</h1> },
]
const app: RouteObject[] = [
  {
    path: '*',
    element: (
      <AppPages
        routes={pages}
        dialog={
          <Suspense fallback={null}>
            <Dialog />
          </Suspense>
        }
      />
    ),
  },
]

const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const heading = (text: string) => [...document.querySelectorAll('h1')].find((h) => h.textContent === text)
const openApp = async (entries: InitialEntry[] | ((fx: FxMounted['fx']) => string[]), routes = app) => {
  m = await mount(null, { entries, routes, signIn: true, fixtures: { mode: 'accounts' } })
}

describe('the page behind the settings dialog', () => {
  it('stays drawn from the click until the dialog is there', async () => {
    await openApp(['/s/default/recent'])
    await settle(() => heading('The recent pages') !== undefined, 'the page')
    // Every change of the document is looked at: at none of them is the page gone.
    let gone = 0
    const watch = new MutationObserver(() => {
      if (!heading('The recent pages')) gone++
    })
    watch.observe(document.body, { childList: true, subtree: true })
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'open settings'))
    expect(locationText()).toBe('/settings/preferences')
    expect(heading('The recent pages')).toBeDefined()
    expect(dialog()).toBeNull()
    await settle(() => dialog() !== null, 'the dialog')
    watch.disconnect()
    expect(gone).toBe(0)
    expect(heading('The recent pages')).toBeDefined()
  })

  it('is inert while the dialog is open, and the dialog is not inside it', async () => {
    await openApp(['/s/default/recent'])
    await settle(() => heading('The recent pages') !== undefined, 'the page')
    expect(heading('The recent pages')!.closest('[inert]')).toBeNull()
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'open settings'))
    await settle(() => dialog() !== null, 'the dialog')
    expect(heading('The recent pages')!.closest('[inert]')).not.toBeNull()
    expect(dialog()!.closest('[inert]')).toBeNull()
  })

  it('is the same page when the dialog closes: made once, text kept, location effects not run again', async () => {
    await openApp(['/s/default/recent'])
    await settle(() => heading('The recent pages') !== undefined, 'the page')
    const input = () => document.querySelector<HTMLInputElement>('input[aria-label="note"]')!
    const before = input()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(before, 'half a thought')
      before.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const effects = counts.effects
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'open settings'))
    await settle(() => dialog() !== null, 'the dialog')
    // Moving between the sections is not the page's business either.
    await click([...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === t.settingsUi.sections.security))
    await settle(() => locationText() === '/settings/security', 'the section')
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.settingsUi.close))
    await settle(() => locationText() === '/s/default/recent' && dialog() === null, 'closed')
    expect(input()).toBe(before)
    expect(input().value).toBe('half a thought')
    expect(counts.mounts).toBe(1)
    expect(counts.effects).toBe(effects)
  })

  it('a link without the place to return to (the page in the address is left) still shows the page it was on', async () => {
    await openApp(['/s/default/recent'])
    await settle(() => heading('The recent pages') !== undefined, 'the page')
    await click([...document.querySelectorAll('a')].find((a) => a.textContent === 'to security'))
    await settle(() => dialog() !== null, 'the dialog')
    // No `from`: the home of the space, never an empty area.
    expect(heading('The home of the space')).toBeDefined()
  })

  it("the title is the page's again once the dialog is closed", async () => {
    await openApp(['/s/default/recent'])
    await settle(() => heading('The recent pages') !== undefined, 'the page')
    expect(document.title).toBe(`Recent · ${t.appName}`)
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'open settings'))
    await settle(() => dialog() !== null, 'the dialog')
    expect(document.title).toContain(t.settingsUi.title)
    await press(dialog()!, 'Escape')
    await settle(() => locationText() === '/s/default/recent' && dialog() === null, 'closed')
    expect(document.title).toBe(`Recent · ${t.appName}`)
  })

  it('an address with more than a section is not settings: not found, no dialog', async () => {
    await openApp(['/settings/profile/deeper'])
    await settle(() => heading('elsewhere') !== undefined, 'not found')
    expect(dialog()).toBeNull()
  })

  it('Escape goes back one entry, to the page', async () => {
    await openApp(['/s/default/recent'])
    await settle(() => heading('The recent pages') !== undefined, 'the page')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'open settings'))
    await settle(() => dialog() !== null, 'the dialog')
    await press(dialog()!, 'Escape')
    await settle(() => locationText() === '/s/default/recent', 'back')
    expect(heading('The recent pages')).toBeDefined()
    expect(dialog()).toBeNull()
  })

  it('a direct address draws the home of the space behind it', async () => {
    await openApp(['/settings/profile'])
    await settle(() => dialog() !== null, 'the dialog')
    await settle(() => heading('The home of the space') !== undefined, 'the home behind')
    expect(heading('The home of the space')!.closest('[inert]')).not.toBeNull()
    // Closing a direct address goes to the top; the address was never a place of the app.
    await press(dialog()!, 'Escape')
    await settle(() => dialog() === null, 'closed')
  })

  it('a section the person lacks goes to theirs and an error in the address is kept, the page staying behind', async () => {
    await openApp([
      { pathname: '/settings/bogus', search: '?sso_error=idp_error', state: { from: '/s/default/recent' } },
    ])
    await settle(() => dialog() !== null, 'the dialog')
    await settle(() => locationText() === '/settings/profile?sso_error=idp_error', 'redirected')
    expect(heading('The recent pages')).toBeDefined()
  })
})

describe('an open editor behind the dialog', () => {
  it('keeps its editor, its text and its element through opening and closing settings', async () => {
    const editorPage: RouteObject[] = [
      {
        path: 's/:space/p/:id',
        element: (
          <SidebarProvider>
            <QuickCaptureProvider>
              <FileOpsProvider>
                <PageEditor />
                <SettingsLink />
              </FileOpsProvider>
            </QuickCaptureProvider>
          </SidebarProvider>
        ),
      },
    ]
    function SettingsLink() {
      const openSettings = useOpenSettings()
      return (
        <button type="button" data-testid="settings-open" onClick={() => openSettings('preferences')}>
          settings
        </button>
      )
    }
    const routes: RouteObject[] = [
      {
        path: '*',
        element: (
          <AppPages
            routes={editorPage}
            dialog={
              <Suspense fallback={null}>
                <Dialog />
              </Suspense>
            }
          />
        ),
      },
    ]
    await openApp((fx) => {
      const shared = sharedSpace(fx.data, 'editor')
      const space = shared.info.id
      const page = fx.on(space)('POST', '/pages', { folder: 'Notes', meta: { title: '当前页' }, body: 'first line' })
        .body as { id: string }
      return [`/s/${space}/p/${page.id}`]
    }, routes)
    await settle(() => document.querySelector('.pb-prose') !== null, 'the editor')
    const body = bodyEl()
    const editor = editorOf()
    await act(async () => {
      editor.commands.insertContent(' and typed since')
    })
    const text = editor.getText()
    expect(text).toContain('typed since')
    const requests = m!.requests.length
    await click(document.querySelector('[data-testid="settings-open"]'))
    await settle(() => dialog() !== null, 'the dialog')
    // The same editor is behind the dialog, with its text.
    expect(bodyEl()).toBe(body)
    expect(editorOf().getText()).toBe(text)
    await press(dialog()!, 'Escape')
    await settle(() => dialog() === null && /\/p\//.test(locationText()), 'closed')
    expect(bodyEl()).toBe(body)
    expect(editorOf()).toBe(editor)
    expect(editorOf().getText()).toBe(text)
    expect(editor.isDestroyed).toBe(false)
    // The tab is named for the page again, not for settings.
    expect(document.title).toBe(`当前页 · ${t.appName}`)
    // Nothing of the page was read again for it (the dialog's own requests are not the page's).
    const pageReads = m!.requests.slice(requests).filter((r) => /\/pages\//.test(r.url) && r.method === 'GET')
    expect(pageReads).toEqual([])
  })
})
