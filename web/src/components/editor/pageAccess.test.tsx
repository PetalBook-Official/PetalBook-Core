// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/react'
import { sharedSpace, type SpaceData } from '@/api/fixtures/data/model'
import { OfflineBar } from '@/components/OfflineBar'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { draftRef, loadDraft, saveDraft } from '@/editor/draftStore'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import PageEditor from '@/pages/PageEditor'
import { click as menuClick } from './pageTestKit'
import { byLabel, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// One page of a space the person only reads that the page itself lets them edit (docs/api.md, "Editing in the space").

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

function Place() {
  useOfflineBarPlace()
  return null
}

const typed = {
  baseRev: 'gone',
  fields: { title: 'Plan', subtitle: '', source: [], tags: [] },
  bodyText: 'Typed here\n',
  savedAt: 1,
  token: 'a',
} as unknown as Parameters<typeof saveDraft>[1]

let space: SpaceData
let id = ''
async function open(by: 'nothing' | 'name' | 'format' | 'draft' | 'all') {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, 'owner')
      const made = fx.on(space.info.id)('POST', '/pages', { folder: '', meta: { title: 'Plan' }, body: 'Agenda\n' })
      id = (made.body as { id: string }).id
      if (by === 'all') return [`/s/${space.info.id}/p/${id}`]
      if (by === 'draft') {
        const on = fx.on(space.info.id)
        const { rev } = on('GET', `/pages/${id}`, undefined).body as { rev: string }
        on('PUT', `/pages/${id}/draft`, { baseRev: rev, prev: '', meta: { title: 'Mine' }, body: 'My draft\n' })
        turnNewer()
        return [`/s/${space.info.id}/p/${id}`]
      }
      if (by === 'format') {
        const page = space.pages.find((p) => p.id === id)!
        page.meta = { ...page.meta, petalbook_format: 2 }
        // Typed on this device before: it is not lost, and not put into the page.
        const me = fx.data.auth.users[0]!.id
        saveDraft(draftRef(me, space.info.id, id), typed)
        return [`/s/${space.info.id}/p/${id}`]
      }
      Object.assign(space.info, { role: 'viewer', permissions: ['read'] })
      const me = fx.data.auth.users[0]!.id
      space.pageSharing = {
        [id]: {
          who: 'members',
          link: null,
          openers: [],
          people: by === 'name' ? [{ user: me, access: 'edit', at: 0, by: me }] : [],
        },
      }
      return [`/s/${space.info.id}/p/${id}`]
    },
    routes: [
      {
        path: '/s/:space/p/:id',
        element: (
          <SidebarProvider>
            <Place />
            <OfflineBar />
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
  await settle(() => !!document.querySelector('.ProseMirror'), 'the page')
}
function turnNewer() {
  const page = space.pages.find((p) => p.id === id)!
  page.meta = { ...page.meta, petalbook_format: 2 }
  page.body = 'Newer text\n'
}
const text = () => document.querySelector('.ProseMirror')!
const title = () => document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t.editor.titlePlaceholder}"]`)

describe('a page of a space that is only read', () => {
  it('is only read without more', async () => {
    await open('nothing')
    expect(text().getAttribute('contenteditable')).toBe('false')
  })

  it('is edited by who was added by name, with its title, and nothing else of the page', async () => {
    await open('name')
    await settle(() => text().getAttribute('contenteditable') === 'true', 'the editor')
    expect(title()?.readOnly).toBe(false)
    expect(document.body.textContent).not.toContain(t.editor.tagsPlaceholder)
    await act(async () => void (text() as unknown as { editor: Editor }).editor.commands.insertContentAt(1, 'New '))
    await act(
      async () =>
        void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })),
    )
    await settle(() => space.pages.find((p) => p.id === id)!.body.startsWith('New Agenda'), 'the save')
  })
})

describe('a page that a newer version made', () => {
  it('is shown and not edited, says why, and is still moved and deleted', async () => {
    await open('format')
    const row = () => document.querySelector('[data-slot="offline-bar"]')
    await settle(() => row() !== null, 'why')
    expect(row()!.textContent).toContain(tcn.newer.kept)
    // In that row alone: nothing stands between the page's bar and its text.
    expect(document.querySelectorAll('[data-slot="newer-format"]')).toHaveLength(0)
    expect(text().getAttribute('contenteditable')).toBe('false')
    expect(text().textContent).toContain('Agenda')
    expect(title()?.readOnly ?? true).toBe(true)
    await menuClick(byLabel(t.editor.more)!)
    await settle(() => document.querySelector('[data-slot="action-menu"]') !== null, 'the menu')
    const items = [...document.querySelectorAll('[data-slot="action-menu"] [role="option"]')].map((o) => o.textContent)
    const has = (label: string) => items.some((x) => x?.includes(label))
    expect([t.editor.move, t.editor.delete, t.cover.add, t.pageWidth.menu].map(has)).toEqual([true, true, false, false])
    expect(m!.fx.requests.filter((r) => r.method !== 'GET' && r.url.includes(id))).toEqual([])
    const me = m!.fx.data.auth.users[0]!.id
    expect(loadDraft(draftRef(me, space.info.id, id))?.bodyText).toBe('Typed here\n')
  })

  const row = () => document.querySelector('[data-slot="offline-bar"]')
  // The one row says it, with its button: nothing else stands over the page.
  const own = () => {
    expect(document.querySelector('[data-slot="lost-access-bar"]')).toBeNull()
    return row()?.querySelector('button') ? row() : null
  }
  const writes = () => m!.fx.requests.filter((r) => r.method !== 'GET' && r.url.includes(id))
  const look = () =>
    act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('focus'))
    })
  const write = (s: string) =>
    act(async () => void (text() as unknown as { editor: Editor }).editor.commands.insertContentAt(1, s))
  async function copied(): Promise<string> {
    let got = ''
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), { clipboard: { writeText: async (s: string) => void (got = s) } }),
    )
    try {
      await act(async () => own()!.querySelector('button')!.click())
    } finally {
      vi.unstubAllGlobals()
    }
    return got
  }

  it('offers what was typed on this device before, and keeps it', async () => {
    await open('format')
    await settle(() => own() !== null, 'the bar')
    expect(own()!.textContent).toContain(tcn.newer.kept)
    const got = await copied()
    expect(got).toContain('title: Plan')
    expect(got).toContain('Typed here')
    expect(got).not.toMatch(/petalbook_format|^id:/m)
    expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()
    expect(writes()).toEqual([])
    expect(loadDraft(draftRef(m!.fx.data.auth.users[0]!.id, space.info.id, id))?.bodyText).toBe('Typed here\n')
  })

  it('offers a draft of the person’s that the server has', async () => {
    await open('draft')
    const before = writes().length
    await settle(() => own() !== null, 'the bar')
    expect(text().textContent).toContain('Newer text')
    const got = await copied()
    expect(got).toContain('title: Mine')
    expect(got).toContain('My draft')
    expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()
    expect(writes()).toHaveLength(before)
  })

  it('has no such bar where nothing of the person’s is left', async () => {
    await open('all')
    turnNewer()
    await look()
    await settle(() => row() !== null, 'why')
    expect(text().textContent).toContain('Newer text')
    expect(text().getAttribute('contenteditable')).toBe('false')
    expect(own()).toBeNull()
  })

  it('becomes one while it is written in: it is only read from then on, and the text is kept and offered', async () => {
    await open('all')
    await settle(() => text().getAttribute('contenteditable') === 'true', 'the editor')
    // The app has not read the page since: the server refuses the save.
    turnNewer()
    await write('Mine ')
    await act(
      async () =>
        void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })),
    )
    await settle(() => row() !== null && own() !== null, 'the row and the bar')
    expect(text().getAttribute('contenteditable')).toBe('false')
    expect(text().textContent).toContain('Mine Agenda')
    expect(await copied()).toContain('Mine Agenda')
    expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()
    expect(space.pages.find((p) => p.id === id)!.body).toBe('Newer text\n')
    const kept = () => loadDraft(draftRef(m!.fx.data.auth.users[0]!.id, space.info.id, id))
    expect(JSON.stringify(kept())).toContain('Mine Agenda')
    await m!.unmount()
    m = undefined
  })
})
