// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Link } from 'react-router'
import type { Editor } from '@tiptap/react'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { SpaceData } from '@/api/fixtures/data/model'
import { setEditableQuietly } from '@/components/editor/editable'
import { OfflineBar } from '@/components/OfflineBar'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'
import { t } from '@/i18n'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { answer, question } from '@/testing/question'

// A page edited by somebody who has only that page (docs/api.md, "Editing a page that is shared").

beforeAll(installDomShims)
beforeAll(() => {
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
// Its code is read when a page can first be edited: not within the wait of the first test.
beforeAll(() => import('./SharedEditor').then(() => undefined))
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

function Place() {
  useOfflineBarPlace()
  return null
}

const PAGE = '01FPLAN001'
const OTHER = '01FPLAN002'
let space: SpaceData

async function show(
  access: 'read' | 'edit' = 'edit',
  byLink = false,
  maxUpload?: number,
  more = '',
  format?: number,
  title = 'Plan',
) {
  m = await mount(null, {
    signIn: true,
    routes: [
      {
        path: '/s/:space',
        element: (
          <TenantProvider>
            <SidebarProvider>
              <Place />
              <OfflineBar />
              <SpaceGate />
              <Link to="/elsewhere">elsewhere</Link>
            </SidebarProvider>
          </TenantProvider>
        ),
        children: [{ path: 'p/:id', element: <p>editor</p> }],
      },
      { path: '/elsewhere', element: <p>Another place</p> },
    ],
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
      Object.assign(me, { siteAdmin: false, role: 'member', permissions: [] })
      space = foreignSpace(fx, 'Layoffs 2027')
      space.maxUpload = maxUpload
      const page = { folder: '', updated: 0 }
      space.pages.push({
        ...page,
        id: PAGE,
        file: 'Plan.md',
        meta: { title, ...(format && { petalbook_format: format }) },
        body: `Agenda [x](/p/${OTHER})${more}`,
      })
      space.pages.push({ ...page, id: OTHER, file: 'Other.md', meta: { title: 'Other' }, body: 'words' })
      space.pageSharing = {
        [PAGE]: { who: 'members', link: null, openers: [], people: [{ user: me.id, access, at: 0, by: me.id }] },
      }
      if (byLink)
        space.pageSharing[PAGE] = {
          who: 'signedIn',
          access,
          link: { id: '01FLINK001', key: 'k', ends: null },
          openers: [{ user: me.id, at: 0, link: '01FLINK001', blocked: false }],
        }
      return [`/s/${space.info.id}/p/${PAGE}`]
    },
  })
  await settle(() => text().includes('Agenda'), 'the page')
}
const text = () => document.body.textContent ?? ''
const body = () => space.pages.find((p) => p.id === PAGE)!.body
const editor = () => (document.querySelector('.ProseMirror') as unknown as { editor: Editor }).editor
const add = (words: string) => act(async () => void editor().commands.insertContentAt(1, words))
const writes = () => m!.requests.filter((r) => r.method !== 'GET' && r.url.includes('/shared/'))
const save = () =>
  act(
    async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })),
  )
const access = () => space.pageSharing![PAGE].people![0]

describe('what Markdown shows nothing of', () => {
  const NOTE = ' [](https://hidden.example)\n\n[//]: # (internal note)'
  const page = () => document.querySelector('.ProseMirror')!.innerHTML
  it('is not in a shared page that can only be read', async () => {
    await show('read', false, undefined, NOTE)
    expect(page()).toContain('Agenda')
    expect(page()).not.toMatch(/internal note|hidden\.example/)
  })
  it('is there for who edits it, and gone when they may no longer', async () => {
    await show('edit', false, undefined, NOTE)
    await settle(() => !!document.querySelector('.ProseMirror[contenteditable="true"]'), 'the editor')
    expect(page()).toMatch(/hidden\.example.*internal note/)
    await act(async () => setEditableQuietly(editor(), false))
    expect(page()).not.toMatch(/internal note|hidden\.example/)
  })
})

describe('a shared page without a title', () => {
  it('has nothing in its place on paper', async () => {
    await show('read', false, undefined, '', undefined, '')
    const heading = document.querySelector('[data-slot="shared-page"] h1')!
    expect(heading.textContent).toBe(tps.reader.untitled)
    expect(heading.classList).toContain('print:hidden')
  })
})

describe('a shared page that can be edited', () => {
  it('puts only a sentence on paper while its space allows no copies, also for who edits it by the link', async () => {
    const marked = () => 'noCopies' in document.documentElement.dataset
    // Coming back to the window asks for the state, as the interval does.
    const ask = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')))
    await show('edit', true)
    await settle(() => !!document.querySelector('.ProseMirror[contenteditable="true"]'), 'the editor')
    expect(marked()).toBe(false)
    space.info.canExport = false
    await add('New ')
    await ask()
    await settle(marked, 'the sentence')
    expect(document.querySelector('body > [data-slot="no-copies-print"]')!.textContent).toBe(tps.reader.noCopies)
    // What is typed stays, and the editor with it.
    expect(document.querySelector('.ProseMirror')!.textContent).toContain('New Agenda')
    space.info.canExport = true
    await ask()
    await settle(() => !marked(), 'the page again')
  })

  it('saves what is typed on the routes of the page, and keeps the links it does not name', async () => {
    await show()
    await settle(() => !!document.querySelector('.ProseMirror[contenteditable="true"]'), 'the editor')
    await add('New ')
    await save()
    await settle(() => body().startsWith('New Agenda'), 'the save')
    expect(body()).toContain(`(/p/${OTHER})`)
    expect(writes().length).toBeGreaterThan(0)
    expect(m!.requests.some((r) => r.url.includes(`/spaces/${space.info.id}/pages`))).toBe(false)
    expect(text()).not.toContain('Layoffs')
  })

  it('gives the title only to who was added by name, and is only text to a reader', async () => {
    await show()
    expect(document.querySelector('textarea')).not.toBeNull()
    await m!.unmount()
    await show('edit', true)
    expect(document.querySelector('[data-slot="shared-editor"]')).not.toBeNull()
    expect(document.querySelector('textarea')).toBeNull()
    await m!.unmount()
    await show('read')
    expect(document.querySelector('[data-slot="shared-editor"]')).toBeNull()
  })

  it('of a newer version is only read, and the row at the top of the window alone says why', async () => {
    await show('edit', false, undefined, '', 2)
    const row = () => document.querySelector('[data-slot="offline-bar"]')
    await settle(() => row() !== null, 'the row')
    expect(row()!.textContent).toContain(t.permissions.newerFormat)
    expect(document.querySelector('[data-slot="shared-page"]')!.textContent).not.toContain(t.permissions.newerFormat)
    await click([...document.querySelectorAll('a')].find((a) => a.textContent === 'elsewhere')!)
    await settle(() => row() === null, 'the row to go')
  })

  it('turned into one while it is edited: the row says why, and what was typed can still be copied', async () => {
    await show()
    space.pages.find((p) => p.id === PAGE)!.meta.petalbook_format = 2
    await add('Mine ')
    await save()
    // One notice at a time: the one with the copy, which says why too.
    const card = () => document.querySelector('[data-slot="lost-access-bar"]')
    await settle(() => card()?.textContent?.includes(t.permissions.newerFormat) === true, 'the notice', 750)
    expect(document.querySelectorAll('[data-notice-card]')).toHaveLength(1)
    expect(text()).toContain('Mine Agenda')
    expect(card()!.textContent).toContain(tsh.copyText)
    expect(body()).not.toContain('Mine')
  })

  it('stays with the text when the access becomes reading, and offers to copy it', async () => {
    await show()
    access().access = 'read'
    await add('Mine ')
    await save()
    await settle(() => text().includes(tps.editing.toReadText), 'the notice')
    expect(text()).toContain('Mine Agenda')
    await settle(() => !!document.querySelector('[data-slot="view-only"]'), 'that it is only read now')
    expect(text()).toContain(tsh.copyText)
    expect(body()).not.toContain('Mine')
  })

  it('is taken off the screen when the access is gone, and what was not saved can still be copied', async () => {
    await show()
    space.pageSharing![PAGE].people = []
    await add('Mine ')
    await save()
    await settle(() => text().includes(tps.reader.goneTitle), 'the notice')
    expect(document.querySelector('.ProseMirror')).toBeNull()
    expect(text()).toContain(tsh.copyText)
  })

  it('merges with what somebody else saved, or asks', async () => {
    await show()
    const p = space.pages.find((x) => x.id === PAGE)!
    await add('Mine ')
    p.body = `Theirs [x](/p/${OTHER})`
    p.updated++
    await save()
    await settle(() => !!document.querySelector('[role="alertdialog"],[role="dialog"]'), 'the question')
    expect(text()).toContain(t.conflict.title)
    expect(body()).toContain('Theirs')
  })

  // The rule of every editor (editor/leaveRule.ts).
  it('is left without a question when the text is on this device, and asks when it is not', async () => {
    const out = () => [...document.querySelectorAll('a')].find((a) => a.textContent === 'elsewhere')!
    const refused = async () => {
      m!.fx.fail('PUT', `/api/shared/${space.info.id}/${PAGE}/draft`, 500, { code: 'internal' })
      await add('Mine ')
      await save()
      await settle(() => m!.requests.some((x) => x.url.endsWith('/draft')), 'the refusal')
    }
    await show()
    await refused()
    await click(out())
    await settle(() => text().includes('Another place'), 'the other page')
    expect(question()).toBeNull()
    expect(JSON.stringify({ ...localStorage })).toContain('Mine ')
    await m!.unmount()
    localStorage.clear()

    const set = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith('pb.draft.')) throw new Error('full')
      set.call(this, k, v)
    })
    await show()
    await refused()
    await click(out())
    await answer(t.editor.leaveNotKept, 'keep')
    expect(text()).toContain('Mine Agenda')
    await click(out())
    await answer(t.editor.leaveNotKept, 'discard')
    await settle(() => text().includes('Another place'), 'the other page')
  })

  it('says that too much was changed in a short time, and keeps the text', async () => {
    await show()
    const late = { headers: { 'Retry-After': '60' } }
    m!.fx.fail('PUT', `/api/shared/${space.info.id}/${PAGE}/draft`, 429, { code: 'link_limit' }, late)
    m!.fx.fail('PUT', `/api/shared/${space.info.id}/${PAGE}`, 429, { code: 'link_limit' }, late)
    await add('Mine ')
    await save()
    await settle(() => document.body.innerHTML.includes(tps.editing.limit), 'the reason')
    expect(document.querySelector('.ProseMirror')!.textContent).toContain('Mine Agenda')
    expect(body()).not.toContain('Mine')
  })

  it('takes a file up to what the organization of the page allows, not the person’s own', async () => {
    await show('edit', false, 4)
    const paste = (name: string, size: number) =>
      act(async () => {
        const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown }
        e.clipboardData = { files: [new File([new Uint8Array(size)], name)], getData: () => '', types: ['Files'] }
        document.querySelector('.ProseMirror')!.dispatchEvent(e)
      })
    const uploads = () => m!.requests.filter((x) => x.url.includes('/assets'))
    await paste('large.pdf', 5)
    expect(uploads()).toHaveLength(0)
    await paste('small.pdf', 4)
    await settle(() => uploads().length === 1, 'the upload')
  })
})
