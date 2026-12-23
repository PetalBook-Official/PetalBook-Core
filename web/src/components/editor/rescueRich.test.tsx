// @vitest-environment jsdom
import { ours } from '@/testing/ours'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Editor } from '@tiptap/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'sonner'
import { spaceApi } from '@/api/client'
import { keys } from '@/api/hooks'
import { sharedSpace } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { RescuedTexts } from '@/components/RescuedTexts'
import { SidebarProvider } from '@/components/ui/sidebar'
import { draftRef, loadDraft, saveDraft, unsentDrafts, type DraftContent } from '@/editor/draftStore'
import { dismissRescued, rescuedTexts } from '@/lib/rescuedText'
import PageEditor from '@/pages/PageEditor'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'

// The session ends while text typed in the rich editor is on no server and, because the browser's storage is blocked,
// in no local draft: the text is held in memory and offered, as Markdown, above the sign-in page (lib/rescuedText).

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})
const realMatchMedia = window.matchMedia
beforeEach(() => {
  localStorage.clear()
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
    ...{ query },
  })) as typeof window.matchMedia
})
let m: FxMounted | undefined
let card: { root: Root; el: HTMLElement } | undefined
const realSetItem = Storage.prototype.setItem
afterEach(async () => {
  Storage.prototype.setItem = realSetItem
  await act(async () => card?.root.unmount())
  card?.el.remove()
  card = undefined
  await m?.unmount()
  m = undefined
  window.matchMedia = realMatchMedia
  rescuedTexts().forEach(dismissRescued)
})

let space = ''
async function openPage(before?: (ref: string) => void) {
  localStorage.setItem('pb.editor.mode', 'rich')
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, 'owner').info.id
      const owner = fx.on(space) as (method: string, path: string, body?: unknown) => { body: { id: string } }
      const id = owner('POST', '/pages', { folder: 'Notes', meta: { title: '救援' }, body: '开头\n' }).body.id
      const own = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
      before?.(draftRef(own, space, id))
      return [`/s/${space}/p/${id}`]
    },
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
  await settle(() => document.querySelector('.pb-prose') !== null, 'the editor')
}
const editorOf = () => (document.querySelector('.pb-prose') as unknown as { editor: Editor }).editor
// Text typed at the end of the first line; `bold` is typed in bold.
const typeInEditor = (text: string, bold = '') =>
  act(async () => {
    editorOf().commands.focus('end')
    editorOf().commands.insertContent(text)
    if (bold) editorOf().commands.insertContent({ type: 'text', text: bold, marks: [{ type: 'bold' }] })
  })
// Every request now fails the way a request does once the session has ended.
async function sessionEnds() {
  globalThis.fetch = async () =>
    ours(JSON.stringify({ error: { code: 'unauthenticated', message: 'signed out' } }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  await act(async () => {
    await spaceApi(space)
      .tags()
      .catch(() => undefined)
  })
}
async function showCard() {
  const el = document.createElement('div')
  document.body.append(el)
  const root = createRoot(el)
  // Above the sign-in page: nobody is signed in.
  const qc = new QueryClient()
  qc.setQueryData(keys.session, { mode: 'accounts', user: null })
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <RescuedTexts />
      </QueryClientProvider>,
    ),
  )
  card = { root, el }
}

describe('the session ends with unsaved text in the rich editor', () => {
  it('browser storage blocked: the text is kept in memory as Markdown and shown with Copy', async () => {
    await openPage()
    Storage.prototype.setItem = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    await typeInEditor('，我刚输入的', '重要')
    await sessionEnds()
    const kept = rescuedTexts()
    expect(kept).toHaveLength(1)
    // The whole page as a save would write it: the header, then the body.
    expect(kept[0].text).toMatch(/^---\n[\s\S]*title: "?救援"?[\s\S]*---\n/)
    expect(kept[0].text).toContain('我刚输入的**重要**')
    expect(kept[0].title).toBe('救援')
    await showCard()
    expect(card!.el.querySelector('textarea')!.value).toContain('**重要**')
    expect([...card!.el.querySelectorAll('button')].map((b) => b.textContent)).toContain(t.modes.rescued.copy)
  })

  it('browser storage blocked, only the title edited: the card holds the page with the new title', async () => {
    await openPage()
    Storage.prototype.setItem = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    const title = document.querySelector<HTMLTextAreaElement>('textarea[aria-label]')!
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      set.call(title, '新的标题')
      title.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await sessionEnds()
    const kept = rescuedTexts()
    expect(kept).toHaveLength(1)
    expect(kept[0].title).toBe('新的标题')
    expect(kept[0].text).toMatch(/^---\n[\s\S]*title: "?新的标题"?[\s\S]*---\n/)
    expect(kept[0].text).toContain('开头')
  })

  it('browser storage works: the local draft holds it, nothing is duplicated in memory', async () => {
    await openPage()
    await typeInEditor('，存得下的内容')
    await sessionEnds()
    expect(rescuedTexts()).toEqual([])
    expect(Object.keys(localStorage).some((k) => k.startsWith('pb.draft.'))).toBe(true)
  })

  it('the editor is left while the storage is full and the server is away: the text is shown, not said to be kept', async () => {
    await openPage()
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    globalThis.fetch = () => Promise.reject(new TypeError('offline'))
    await typeInEditor('，没处放的内容')
    // Said in full, not by the icon of a narrow bar alone.
    const said = () => toast.getToasts().some((x) => 'title' in x && x.title === t.editor.save.notKept)
    await settle(said, 'the notice')
    await m!.unmount()
    m = undefined
    await settle(() => rescuedTexts().length === 1, 'the text')
    expect(rescuedTexts()[0].text).toContain('没处放的内容')
  })
})

describe('a stored draft whose body this version cannot read', () => {
  const odd = {
    baseRev: 'r',
    fields: { title: '救援', subtitle: '', source: [], tags: [] },
    bodyJson: { type: 'doc', content: [{ type: 'fromTheFuture', content: [{ type: 'text', text: '以后的文字' }] }] },
    savedAt: Date.now() - 1000,
    token: 'odd',
  } satisfies DraftContent
  let ref = ''
  const open = () => openPage((r) => void saveDraft((ref = r), odd))
  const stored = () => unsentDrafts(decodeURIComponent(ref.split('/')[0])).filter((d) => d.token === 'odd')

  it('the page opens with the text of the server, and the draft stays as it was and is offered', async () => {
    await open()
    expect(editorOf().getText()).toBe('开头')
    expect(loadDraft(ref)).toMatchObject(odd)
    expect(rescuedTexts()).toHaveLength(1)
    expect(rescuedTexts()[0].text).toContain('以后的文字')
    await m!.unmount()
    m = undefined
    expect(loadDraft(ref)).toMatchObject(odd)
  })

  it('typing keeps both: the draft is put beside, until it is discarded', async () => {
    await open()
    await typeInEditor('，新的')
    await settle(() => loadDraft(ref)?.token !== 'odd', 'the new text stored')
    expect(stored()).toHaveLength(1)
    expect(stored()[0].bodyJson).toEqual(odd.bodyJson)
    await act(async () => rescuedTexts()[0].discard!())
    expect(stored()).toHaveLength(0)
    expect(loadDraft(ref)).not.toBeNull()
  })

  it('with no room to put it beside, it is not written over, and the new text is said not to be kept', async () => {
    await open()
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith('pb.draft.') && k.split('/').length > 3) throw new DOMException('full', 'QuotaExceededError')
      realSetItem.call(this, k, v)
    }
    globalThis.fetch = () => Promise.reject(new TypeError('offline'))
    await typeInEditor('，新的')
    await settle(() => document.body.textContent!.includes(t.editor.save.notKept), 'the status')
    expect(loadDraft(ref)).toMatchObject(odd)
  })
})
