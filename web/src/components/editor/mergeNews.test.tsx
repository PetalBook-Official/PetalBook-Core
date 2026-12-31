// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { typeText } from '@/markdown/testTyping'
import type { HistoryItem, Page, SpaceInfo } from '@/api/types'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { Merge } from '@/editor/saveController'
import { MERGE_SHOWN_MS, mergedBy } from './mergeNews'

// That others' changes came into the text is said in the save state, by nothing that covers the text.

const version = (rev: string, author: string, time = '2026-12-23T12:00:00Z', change: HistoryItem['change'] = 'edit') =>
  ({ commit: `c-${rev}-${author}`, rev, author, time, change, path: 'a.md' }) as HistoryItem

describe('who changed the page', () => {
  const me = ['我', 'wo']
  const list = [version('m1', '我', '4'), version('r3', '乙', '3'), version('r2', '甲', '2'), version('r1', '我', '1')]
  const one = { from: 'r1', upTo: 'm1', own: ['m1'] }
  const names = (merges: Merge[], items: HistoryItem[]) => mergedBy(merges, items, me).map((b) => b.name)

  it('is whoever saved after the version the text was on, without the person’s own save', () => {
    expect(mergedBy([one], list, me)).toEqual([
      { name: '乙', at: '3' },
      { name: '甲', at: '2' },
    ])
  })
  it('has each name once, with its newest time', () => {
    const twice = [version('m1', '我'), version('r3', '乙', '3'), version('r2', '乙', '2'), version('r1', '我', '1')]
    expect(mergedBy([one], twice, me)).toEqual([{ name: '乙', at: '3' }])
  })
  it('is also who saved on top of the person’s own save, when that is what the text is now', () => {
    const items = [version('zhou', '周'), version('m1', '我'), version('lin', '林'), version('r1', '我')]
    expect(names([{ from: 'r1', upTo: 'zhou', own: ['m1'] }], items)).toEqual(['周', '林'])
  })
  it('is not who saved after what the text is', () => {
    expect(names([one], [version('later', '周'), ...list])).toEqual(['乙', '甲'])
  })
  it('is never the person, in several saves, on another device, or under a name they had', () => {
    const items = [
      version('m2', '我'),
      version('m1', '我'),
      version('phone', '我'),
      version('lin', '林'),
      version('r1', '我'),
    ]
    expect(names([{ from: 'r1', upTo: 'm2', own: ['m1', 'm2'] }], items)).toEqual(['林'])
    const renamed = [version('m1', '旧名'), version('phone', '旧名'), version('lin', '林'), version('r1', '旧名')]
    expect(names([one], renamed)).toEqual(['林'])
  })
  it('is never the person, whose name Git writes without some of its signs', () => {
    const items = [version('m1', 'Lin'), version('phone', 'Lin'), version('r1', 'Lin')]
    expect(mergedBy([{ ...one, own: [] }], items, ['Lin.', 'x'])).toEqual([])
  })
  it('is known while the person’s save is not in the history yet', () => {
    expect(names([one], list.slice(1))).toEqual(['乙', '甲'])
    // Their save before it is.
    const again = [version('lin', '林'), version('m1', '我'), version('r1', '我')]
    expect(names([{ from: 'r1', upTo: 'm2', own: ['m1', 'm2'] }], again)).toEqual(['林'])
  })
  it('is nobody when the save may be in the history as part of a later one', () => {
    // The server put m1 and a save of another tab together; what 周 saved after is not in the text.
    const items = [version('zhou', '周'), version('m9', '我'), version('lin', '林'), version('r1', '我')]
    expect(names([one], items)).toEqual([])
  })
  it('is nobody where somebody else’s save, which the text is, is not in the history yet', () => {
    expect(names([{ from: 'r1', upTo: 'zhou', own: [] }], [version('lin', '林'), version('r1', '我')])).toEqual([])
  })
  it('is nobody where the history does not have the version the text was on, or has it twice', () => {
    expect(names([{ ...one, from: 'gone' }], list)).toEqual([])
    expect(names([one], [list[0], version('r1', '乙'), version('r2', '甲'), version('r1', '我')])).toEqual([])
  })
  it('is nobody who only moved the page', () => {
    expect(names([one], [version('m1', '我'), version('r2', '甲', '2', 'move'), version('r1', '我')])).toEqual([])
  })
  it('is everybody of two merges, and nobody when one of them is not known', () => {
    const items = [
      version('m2', '我', '5'),
      version('zhou', '周', '4'),
      version('m1', '我', '3'),
      version('lin', '林', '2'),
      version('r1', '我', '1'),
    ]
    const two = { from: 'm1', upTo: 'm2', own: ['m2'] }
    expect(names([one, two], items)).toEqual(['周', '林'])
    expect(names([{ ...one, from: 'gone' }, two], items)).toEqual([])
  })
})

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

let versions: HistoryItem[] = []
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
  versions = [version(file.rev, MOCK_ADMIN.name, ago(900))]
}
// Typed and saved as a version, which the server answers merged with a paragraph of `who`'s.
async function mergeWith(who: string, rev: string, typed = '，我写的', told: Partial<Page> = {}) {
  versions = [version(rev, MOCK_ADMIN.name, ago(0)), version(`by-${who}`, who, ago(120)), ...versions]
  m!.fx.clear()
  m!.fx.reply('GET', `${base()}/history`, { items: versions, next: '' })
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

  it('does not show the names of the one before when the history cannot be read', async () => {
    await merge()
    await click(icon())
    await settle(() => popover()?.textContent?.includes('暮雪') === true, 'the name')
    // (`mergeWith` clears the answers; the failure goes first.)
    const reply = m!.fx.reply
    m!.fx.reply = (method, path, body, opts) =>
      path.endsWith('/history') ? m!.fx.fail(method, path, 403, { code: 'forbidden' }) : reply(method, path, body, opts)
    await mergeWith('周明', 'm2', '又')
    await settle(() => popover()?.textContent?.includes('暮雪') === false, 'the first name gone')
    expect(popover()?.textContent ?? t.editor.save.mergedText).toContain(t.editor.save.mergedText)
  })

  const person = (name: string) => ({ id: `id-${name}`, name, at: ago(60) })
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
    ['the person themselves, elsewhere', { mergedSelf: true as const }, () => t.editor.save.mergedOwn],
  ])('says in one sentence what the server told: %s', async (_, told, says) => {
    await toldMerge(told)
    await settle(() => sentence() === says(), 'the sentence')
    expect(popover()!.querySelectorAll('li')).toHaveLength(0)
    // What the server told needs no history read.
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

  it.each([
    ['follows a remote', 'ok'],
    ['does not say whether it does', undefined],
  ])('names nobody in a space that %s', async (_, sync) => {
    await merge()
    const { body } = m!.fx.call('GET', '/api/spaces') as { body: { spaces: SpaceInfo[] } }
    m!.fx.reply('GET', '/api/spaces', { ...body, spaces: body.spaces.map((s) => ({ ...s, sync })) })
    await click(icon())
    await settle(() => m!.requests.some((r) => r.url.includes('/history')), 'the history read')
    await settle(() => popover()?.textContent?.includes(t.editor.save.mergedText) === true, 'the sentence')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(popover()!.textContent).not.toContain('暮雪')
  })
})
