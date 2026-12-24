// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useRef } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type { Editor } from '@tiptap/core'
import { typeText } from '@/markdown/testTyping'
import { keys } from '@/api/hooks'
import { sharedSpace } from '@/api/fixtures/data/model'
import { EditorHost } from '@/components/editor/EditorHost'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { t } from '@/i18n'
import { click as menuClick } from '@/components/editor/pageTestKit'
import {
  byLabel,
  click,
  installDomShims,
  locationState,
  locationText,
  mount,
  settle,
  type FxMounted,
} from '@/testing/harness'

// The page editor in a side peek: the same editor session as the full page, in a panel beside a listing. What it
// must never do is lose text: closing, stepping to another page while a save is out, opening the full page, and a
// conflict. The host below stands in for the listing: it keeps the peeked page in `?peek=` as the listing does, and
// changes its own sort with a replace, as the listing does.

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
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

function ListingHost() {
  const { space = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const frameRef = useRef<HTMLDivElement>(null)
  const id = params.get('peek')
  const withPeek = (next: string | null, replace: boolean) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        if (next === null) p.delete('peek')
        else p.set('peek', next)
        return p
      },
      { replace },
    )
  return (
    <div>
      <button
        type="button"
        data-testid="sort"
        onClick={() =>
          setParams(
            (prev) => {
              const p = new URLSearchParams(prev)
              p.set('sort', 'title')
              return p
            },
            { replace: true },
          )
        }
      />
      {/* The listing's previous and next: the peeked page is replaced. */}
      <button type="button" data-testid="step-b" onClick={() => withPeek(pages.b, true)} />
      <button type="button" data-testid="step-a" onClick={() => withPeek(pages.a, true)} />
      {id && (
        <div ref={frameRef} tabIndex={-1} data-testid="frame">
          <EditorHost
            space={space}
            id={id}
            frame={{
              kind: 'peek',
              frameRef,
              onClose: () => withPeek(null, false),
              onExpand: (opts) => void navigate(`/s/${space}/p/${id}`, { state: opts ?? null }),
              onOpenPage: (next) => withPeek(next, true),
            }}
          />
        </div>
      )}
    </div>
  )
}

const shell = (el: React.ReactNode) => (
  <SidebarProvider>
    <QuickCaptureProvider>
      <FileOpsProvider>{el}</FileOpsProvider>
    </QuickCaptureProvider>
  </SidebarProvider>
)

let space = ''
const pages = { a: '', b: '' }
type Owner = (method: string, path: string, body?: unknown) => { status: number; body: unknown }
let owner: Owner

async function openPeek(
  opts: { delay?: (method: string, url: string) => number | Promise<unknown>; bodyA?: string; bodyB?: string } = {},
) {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    delay: opts.delay,
    entries: (fx) => {
      space = sharedSpace(fx.data, 'editor').info.id
      owner = fx.on(space) as Owner
      const make = (title: string, body: string) =>
        (owner('POST', '/pages', { folder: 'Notes', meta: { title }, body }).body as { id: string }).id
      pages.b = make('乙页', opts.bodyB ?? '乙的正文')
      pages.a = make('甲页', opts.bodyA ?? '甲的正文')
      return [`/s/${space}/list?peek=${pages.a}`]
    },
    routes: [
      { path: '/s/:space/list', element: shell(<ListingHost />) },
      { path: '/s/:space/p/:id', element: shell(<PageEditor />) },
    ],
  })
  await settle(() => document.querySelector('.pb-prose') !== null, 'the editor in the peek')
}

const body = () => document.querySelector<HTMLElement>('.pb-prose')!
const editorOf = () => (body() as unknown as { editor: Editor }).editor
const bodyText = () => document.querySelector('.pb-prose')?.textContent ?? ''
async function typeAtEnd(text: string) {
  await act(async () => {
    editorOf().commands.focus('end')
    typeText(editorOf(), text)
  })
}
const fileBody = (id: string) => (owner('GET', `/pages/${id}`).body as { body: string }).body
const requested = (method: string, path: RegExp) =>
  m!.requests.findIndex((r) => r.method === method && path.test(r.url.split('?')[0]))
const lastRequested = (method: string, path: RegExp) =>
  m!.requests.findLastIndex((r) => r.method === method && path.test(r.url.split('?')[0]))
const pagePath = (id: string) => new RegExp(`/pages/${id}$`)
const commitPath = (id: string) => new RegExp(`/pages/${id}/commit$`)
const saveKeys = () =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
  })

describe('an editor session in a peek frame', () => {
  it('typing and then closing commits the text, and the listings are read again', async () => {
    await openPeek()
    const listKey = [...keys.pages(space), 'test']
    m!.qc.setQueryData(listKey, { items: [] })
    await typeAtEnd('，又写了一句')
    await click(byLabel(t.peek.close))
    expect(document.querySelector('.pb-prose')).toBeNull()
    expect(locationText()).toBe(`/s/${space}/list`)
    await settle(() => fileBody(pages.a).includes('又写了一句'), 'the text in the file')
    await settle(() => m!.qc.getQueryState(listKey)?.isInvalidated === true, 'the listings read again')
  })

  it('stepping while a save is out shows the next page at once, and the first again only after its save', async () => {
    // The first page's text is held on its way until the test lets it go: a clock would let it arrive before the
    // next page shows on a busy machine, or when the next page is slow to come, as it is here.
    let letGo = () => {}
    const held = new Promise<void>((resolve) => (letGo = resolve))
    await openPeek({
      delay: (method, url) =>
        method === 'PUT' && url.includes(`/pages/${pages.a}/draft`)
          ? held
          : method === 'GET' && url.endsWith(`/pages/${pages.b}`)
            ? 400
            : 0,
    })
    await typeAtEnd('，在路上')
    await click(document.querySelector('[data-testid="step-b"]'))
    await settle(() => bodyText().includes('乙的正文'), 'the next page in the peek')
    // The next page did not wait for the first one's text, which is still on its way.
    expect(fileBody(pages.a)).not.toContain('在路上')
    const before = lastRequested('GET', pagePath(pages.a))
    // Straight back to the first page while its text is still out: it is read once the text has reached the file,
    // and shows it.
    await click(document.querySelector('[data-testid="step-a"]'))
    letGo()
    await settle(() => bodyText().includes('在路上'), 'the first page with its text')
    const reread = lastRequested('GET', pagePath(pages.a))
    expect(reread).toBeGreaterThan(before)
    expect(reread).toBeGreaterThan(requested('POST', commitPath(pages.a)))
    expect(requested('POST', commitPath(pages.a))).toBeGreaterThan(-1)
    expect(fileBody(pages.a)).toContain('在路上')
  })

  // Someone else's draft of the same page lands after it was opened.
  async function meetConflict() {
    await openPeek()
    const file = owner('GET', `/pages/${pages.a}`).body as { rev: string; meta: Record<string, unknown> }
    owner('PUT', `/pages/${pages.a}/draft`, { prev: '', baseRev: file.rev, meta: file.meta, body: '别人的稿' })
    await typeAtEnd('，我的')
    await saveKeys()
    await settle(() => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null, 'the conflict')
  }

  it('a conflict does not hold the peek open: its text is on this device', async () => {
    await meetConflict()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(byLabel(t.peek.close))
    await settle(() => !locationText().includes('peek='), 'the peek closed')
    expect(confirm).not.toHaveBeenCalled()
    expect(Object.values(localStorage).join('')).toContain('我的')
  })

  it('text this device cannot keep makes close, step and expand ask first; the listing’s own sort does not', async () => {
    const set = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith('pb.draft.')) throw new Error('full')
      set.call(this, k, v)
    })
    await meetConflict()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)

    await click(document.querySelector('[data-testid="sort"]'))
    expect(locationText()).toContain('sort=title')
    expect(locationText()).toContain(`peek=${pages.a}`)
    expect(confirm).not.toHaveBeenCalled()

    await click(byLabel(t.peek.close))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(locationText()).toContain(`peek=${pages.a}`)

    await click(document.querySelector('[data-testid="step-b"]'))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(locationText()).toContain(`peek=${pages.a}`)

    await click(byLabel(t.peek.expand))
    expect(confirm).toHaveBeenCalledTimes(3)
    expect(locationText()).toContain(`/list`)
    expect(bodyText()).toContain('我的')
  })

  it('Cmd-S saves a version', async () => {
    await openPeek()
    await typeAtEnd('，存一版')
    await saveKeys()
    await settle(() => requested('POST', commitPath(pages.a)) > -1, 'the commit')
    await settle(() => fileBody(pages.a).includes('存一版'), 'the text in the file')
    expect(document.querySelector('.pb-prose')).not.toBeNull()
  })

  it('History opens the full page with its history', async () => {
    await openPeek()
    await menuClick(byLabel(t.editor.more)!)
    const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent?.trim() === t.history.open,
    )
    await menuClick(item!)
    await settle(() => locationText() === `/s/${space}/p/${pages.a}`, 'the full page')
    await settle(() => byLabel(t.history.list) !== null, 'the history of the page')
    // Used once: a reload of the page does not open its history again.
    expect((locationState() as { openHistory?: boolean } | null)?.openHistory).toBeUndefined()
    expect(locationText()).toBe(`/s/${space}/p/${pages.a}`)
  })

  it('a link to another page opens it in the peek', async () => {
    await openPeek({ bodyA: '见[乙页](乙页.md)。' })
    await settle(() => body().querySelector('a') !== null, 'the link')
    const link = [...body().querySelectorAll('a')].find((a) => a.textContent === '乙页')!
    await act(async () => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    })
    await settle(() => locationText() === `/s/${space}/list?peek=${pages.b}`, 'the other page in the peek')
    await settle(() => bodyText().includes('乙的正文'), 'the other page shown')
  })

  it('is rich text only, never puts the cursor in the page, and leaves the window’s title alone', async () => {
    localStorage.setItem('pb.editor.mode', 'source')
    document.title = '列表'
    await openPeek({ bodyA: '' })
    expect(document.title).toBe('列表')
    expect(byLabel(t.modes.label)).toBeNull()
    expect(document.querySelector('.cm-editor')).toBeNull()
    expect(document.activeElement === body() || body().contains(document.activeElement)).toBe(false)
    // Neither backlinks nor the page's own history are opened inside the panel.
    expect(byLabel(t.pageLinks.backlinksOpen)).toBeNull()
    // The person's own choice of mode is theirs: the peek does not change it.
    expect(localStorage.getItem('pb.editor.mode')).toBe('source')
  })

  it('deleting the page closes the peek', async () => {
    await openPeek()
    await menuClick(byLabel(t.editor.more)!)
    const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent?.trim() === t.editor.delete,
    )
    await menuClick(item!)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    const yes = [...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')].find(
      (b) => b.textContent?.trim() === t.delete.confirm,
    )
    await click(yes)
    await settle(() => locationText() === `/s/${space}/list`, 'the peek closed')
    expect(owner('GET', `/pages/${pages.a}`).status).toBe(404)
  })
})
