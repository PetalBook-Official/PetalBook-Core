// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { typeText } from '@/markdown/testTyping'
import type { HistoryItem, Page } from '@/api/types'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { MERGE_SHOWN_MS, mergedBy } from './mergeNews'

// That others' changes came into the text is said in the save state, by nothing that covers the text.

const version = (rev: string, author: string, time = '2026-12-23T12:00:00Z', change: HistoryItem['change'] = 'edit') =>
  ({ commit: `c-${rev}-${author}`, rev, author, time, change, path: 'a.md' }) as HistoryItem

describe('who changed the page', () => {
  const list = [version('r4', '我'), version('r3', '乙', '3'), version('r2', '甲', '2'), version('r1', '我', '1')]
  it('is whoever saved after the version the text was on, without the person’s own save', () => {
    expect(mergedBy({ from: 'r1', upTo: 'r4', own: 'r4' }, list)).toEqual([
      { name: '乙', at: '3' },
      { name: '甲', at: '2' },
    ])
  })
  it('has each name once, with its newest time', () => {
    const twice = [version('r3', '乙', '3'), version('r2', '乙', '2'), version('r1', '我', '1')]
    expect(mergedBy({ from: 'r1', upTo: 'r3' }, twice)).toEqual([{ name: '乙', at: '3' }])
  })
  it('is nobody where the history does not tell', () => {
    expect(mergedBy({ from: 'gone', upTo: 'r4', own: 'r4' }, list)).toEqual([])
    expect(mergedBy({ from: 'r1', upTo: 'r2' }, [version('r2', '甲', '2', 'move'), version('r1', '我')])).toEqual([])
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

// Typed and saved as a version, which the server answers merged with a paragraph of 暮雪's.
async function merge() {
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
  const { draft: _draft, ...file } = page
  void _draft
  const base = `/api/spaces/${space}/pages/${id}`
  m.fx.reply('POST', `${base}/commit`, {
    ...file,
    rev: 'merged-rev',
    textRev: 'mine',
    merged: true,
    body: '第一段，我写的\n\n暮雪加的一段\n',
  })
  m.fx.reply('GET', `${base}/history`, {
    items: [
      version('merged-rev', '我'),
      version('theirs', '暮雪', new Date(Date.now() - 120_000).toISOString()),
      version(page.rev, '我'),
    ],
    next: '',
  })
  await act(async () => {
    editor().commands.focus('end')
    typeText(editor(), '，我写的')
  })
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))
  })
  await settle(() => icon().dataset.icon === 'merged', 'the save state saying it')
}

describe('a save that was merged with somebody’s change', () => {
  it('is said in the save state, without a notice, and the text and the focus stay', async () => {
    await merge()
    expect(editor().getText()).toContain('暮雪加的一段')
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0)
    expect(icon().getAttribute('aria-label')).toContain(t.editor.save.merged)
    expect(heard()).toBe(t.editor.save.merged)
    expect(document.activeElement).toBe(document.querySelector('.pb-prose'))
  })

  it('says who and when once it is opened, and goes when it is closed', async () => {
    await merge()
    await click(icon())
    await settle(() => popover()?.textContent?.includes('暮雪') === true, 'the name')
    expect(popover()!.textContent).toContain(t.editor.save.mergedText)
    expect(popover()!.textContent).not.toContain('我，')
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
})
