// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { typeText } from '@/markdown/testTyping'
import type { Page } from '@/api/types'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { MERGE_SHOWN_MS } from './mergeNews'

// That others' changes came into the text is said in the save state, by nothing that covers the text.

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
  vi.useRealTimers()
  await m?.unmount()
  m = undefined
})

let space = ''
let id = ''
const editor = () => (document.querySelector('.pb-prose') as unknown as { editor: Editor }).editor
const icon = () => document.querySelector<HTMLElement>('[data-slot="save-state"]')!
const heard = () => document.querySelector('[data-slot="merge-news"]')!.textContent
const popover = () => document.querySelector<HTMLElement>('[data-slot="popover-content"]')
const base = () => `/api/spaces/${space}/pages/${id}`
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString()

const person = (name: string) => ({ name, at: ago(60) })

let file: Page
async function openPage() {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, 'editor').info.id
      const make = fx.on(space) as (method: string, path: string, body: unknown) => { body: Page }
      id = make('POST', '/pages', { folder: 'Notes', meta: { title: '散步' }, body: '第一段\n' }).body.id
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
  await settle(() => document.querySelector('.pb-prose') !== null, 'the page')
  const page = (m.fx.on(space) as (method: string, path: string) => { body: Page })('GET', `/pages/${id}`).body
  const { draft: _draft, ...rest } = page
  void _draft
  file = rest
}
// Typed and saved as a version, which the server answers merged with a paragraph of `who`'s.
async function mergeWith(
  who: string,
  rev: string,
  typed = '，我写的',
  told: Partial<Page> = { mergedBy: [person(who)] },
) {
  m!.fx.clear()
  // (The server here does not merge: it is told what to answer, the store included.)
  m!.fx.reply('PUT', `${base()}/draft`, { version: `v-${rev}`, baseRev: file.rev, updated: ago(0), stale: false })
  m!.fx.reply('POST', `${base()}/commit`, {
    ...file,
    rev,
    textRev: `text-${rev}`,
    merged: true,
    ...told,
    body: `第一段，我写的\n\n${who}加的一段\n`,
  })
  await act(async () => {
    editor().commands.focus('end')
    typeText(editor(), typed)
  })
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))
  })
  await settle(() => editor().getText().includes(`${who}加的一段`), 'the merged text')
}
async function merge() {
  await openPage()
  await mergeWith('暮雪', 'm1')
  await settle(() => icon().dataset.icon === 'merged', 'the save state saying it')
}

describe('a save that was merged with somebody’s change', () => {
  it('is said in the save state, without a notice, and the text and the focus stay', async () => {
    await merge()
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0)
    expect(icon().getAttribute('aria-label')).toContain(t.editor.save.merged)
    expect(heard()).toBe(t.editor.save.merged)
    expect(document.activeElement).toBe(document.querySelector('.pb-prose'))
  })

  it('says who once it is opened, and goes when it is closed', async () => {
    await merge()
    await click(icon())
    await settle(() => popover()?.textContent?.includes('暮雪') === true, 'the name')
    expect(popover()!.textContent).toContain(t.editor.save.mergedWith('暮雪', 1))
    expect(popover()!.textContent).not.toContain(MOCK_ADMIN.name)
    await click(icon())
    await settle(() => icon().dataset.icon !== 'merged', 'the news gone')
    expect(heard()).toBe('')
  })

  it('goes by itself after a while', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    await merge()
    await act(async () => void (await vi.advanceTimersByTimeAsync(MERGE_SHOWN_MS - 5000)))
    expect(icon().dataset.icon).toBe('merged')
    await act(async () => void (await vi.advanceTimersByTimeAsync(5100)))
    expect(icon().dataset.icon).toBe('cloud-check')
  })

  it('names both when a second comes before the first was read, and is heard again', async () => {
    await merge()
    const first = document.querySelector('[data-slot="merge-news"]')!.firstChild
    await mergeWith('周明', 'm2', '又')
    await settle(() => document.querySelector('[data-slot="merge-news"]')!.firstChild !== first, 'the second heard')
    await click(icon())
    await settle(() => popover()?.textContent?.includes(t.editor.save.mergedWith('周明', 2)) === true, 'both')
  })

  it('names nobody any more when the next one says nothing of whose it was', async () => {
    await merge()
    await click(icon())
    await settle(() => popover()?.textContent?.includes('暮雪') === true, 'the name')
    await mergeWith('周明', 'm2', '又', {})
    await settle(() => popover()?.textContent?.includes('暮雪') === false, 'the first name gone')
    expect(popover()?.textContent ?? t.editor.save.mergedText).toContain(t.editor.save.mergedText)
  })

  const sentence = () => document.querySelector('[data-slot="merged"]')?.textContent
  async function toldMerge(told: Partial<Page>) {
    await openPage()
    await mergeWith('暮雪', 'm1', undefined, told)
    await settle(() => icon().dataset.icon === 'merged', 'the save state saying it')
    await click(icon())
  }

  it.each([
    ['one person', { mergedBy: [person('Li Wen')] }, () => t.editor.save.mergedWith('Li Wen', 1)],
    [
      'the newest of several, and how many there are',
      { mergedBy: [person('周明'), person('暮雪')], mergedMore: 2, mergedSelf: true as const },
      () => t.editor.save.mergedWith('周明', 4),
    ],
    ['nobody', {}, () => t.editor.save.mergedText],
    ['the person themselves, elsewhere', { mergedSelf: true as const }, () => t.editor.save.mergedOwn],
  ])('says in one sentence what the server told: %s', async (_, told, says) => {
    await toldMerge(told)
    await settle(() => sentence() === says(), 'the sentence')
    expect(popover()!.querySelectorAll('li')).toHaveLength(0)
    // The history has names nobody checked.
    expect(m!.requests.some((r) => r.url.includes('/history'))).toBe(false)
  })

  it('names those of both merges once, when a second comes before the first was read', async () => {
    await openPage()
    await mergeWith('暮雪', 'm1', undefined, { mergedBy: [person('暮雪')] })
    await mergeWith('周明', 'm2', '又', { mergedBy: [person('周明'), person('暮雪')] })
    await settle(() => icon().dataset.icon === 'merged', 'the save state saying it')
    await click(icon())
    await settle(() => sentence() === t.editor.save.mergedWith('周明', 2), 'both')
  })
})
