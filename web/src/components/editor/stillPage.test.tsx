// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { useNavigate, type NavigateFunction } from 'react-router'
import type { Editor } from '@tiptap/core'
import { keys } from '@/api/hooks'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { mount, settle, type FxMounted } from '@/testing/harness'
import { installPageShims } from './editorPageKit'
import { firstBlocks } from './stillPage'

// A page that is opened on a phone slides in, and its editor is made once it stands.

const slide = vi.hoisted(() => ({ on: false, told: new Set<() => void>() }))
vi.mock('@/components/ui/slide', async (real) => {
  const { useSyncExternalStore } = await import('react')
  const store = (f: () => void) => {
    slide.told.add(f)
    return () => void slide.told.delete(f)
  }
  return {
    ...(await real<typeof import('@/components/ui/slide')>()),
    useSliding: () => useSyncExternalStore(store, () => slide.on),
  }
})
const move = (on: boolean) =>
  act(async () => {
    slide.on = on
    slide.told.forEach((f) => f())
  })

describe('the first lines of a text', () => {
  const types = (md: string) => firstBlocks(md)?.map((b) => b.type)

  it('are its first blocks, as the editor reads them', () => {
    expect(types('# One\n\nTwo **words**\n\n- three\n- [four](x.md)\n\n> five')).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'blockquote',
    ])
    expect(types('')?.length ?? 0).toBeLessThan(2)
  })

  it('end at what is more than words: its look comes with the editor', () => {
    for (const more of ['![a](a.png)', '```js\none\n\ntwo\n```', '| a |\n| - |\n| b |', '$$\nx\n$$', '<div>a</div>'])
      expect(types(`One\n\n${more}\n\nTwo`), more).toEqual(['paragraph'])
    expect(types('One\n\n> ![a](a.png)\n\nTwo')).toEqual(['paragraph'])
  })

  it('are few of a long text, and whole blocks', () => {
    const long = Array.from({ length: 3000 }, (_, i) => `Paragraph ${i}`).join('\n\n')
    const blocks = firstBlocks(long)!
    expect(blocks.length).toBeGreaterThan(50)
    expect(blocks.length).toBeLessThan(300)
    expect(blocks.at(-1)!.content![0].text).toBe(`Paragraph ${blocks.length - 1}`)
  })

  it('are none where the end of the text says how its beginning reads', () => {
    expect(firstBlocks('One [two][a]\n\n[a]: https://a.example')).toBeNull()
    expect(firstBlocks('One[^1]\n\n[^1]: note')).toBeNull()
  })
})

describe('a page that slides in', () => {
  let m: FxMounted | undefined
  let id = ''
  let go: NavigateFunction = () => {}
  beforeAll(installPageShims)
  beforeEach(() => {
    localStorage.clear()
    slide.on = false
  })
  afterEach(async () => {
    await m?.unmount()
    m = undefined
  })
  function List() {
    go = useNavigate()
    return <p data-slot="list" />
  }
  function Open() {
    go = useNavigate()
    return <PageEditor />
  }
  const open = async (body: string, meta: Record<string, unknown> = {}) => {
    let space = ''
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const shared = sharedSpace(fx.data, 'editor')
        space = shared.info.id
        const made = fx.on(space)('POST', '/pages', { folder: 'Notes', meta: { title: '当前页', ...meta }, body })
        id = (made.body as { id: string }).id
        return [`/s/${space}/list`]
      },
      routes: [
        { path: '/s/:space/list', element: <List /> },
        {
          path: '/s/:space/p/:id',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <Open />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
      ],
    })
    await settle(() => document.querySelector('[data-slot="list"]') !== null, 'the list')
    // A list has said the title of the page before it is opened.
    m.qc.setQueryData([...keys.space(space), 'a list'], [{ id, folder: 'Notes', title: '当前页' }])
    slide.on = true
    await act(async () => void go(`/s/${space}/p/${id}`))
  }
  const editor = () => document.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')
  const waiting = () => document.querySelector('[data-skeleton="editor"]')
  const part = (name: string) => document.querySelector(`[data-same="${name}|${id}"]`)

  it('shows its fields and first lines as they will be, and has its editor once it stands', async () => {
    await open('First line\n\nSecond line', { tags: ['spring'] })
    await settle(() => part('text') !== null, 'the still page')
    expect(editor()).toBeNull()
    expect(waiting()!.querySelector('.pb-title')!.textContent).toBe('当前页')
    expect(part('fields')!.textContent).toContain('spring')
    expect(part('text')!.textContent).toBe('First lineSecond line')
    // For the eye alone: what is pressed there would be lost.
    for (const name of ['subtitle', 'fields', 'text']) expect(part(name)!.hasAttribute('inert')).toBe(true)
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(waiting()).toBeNull()
    expect(part('text')!.textContent).toBe('First lineSecond line')
    expect(part('text')!.contains(editor())).toBe(true)
  })

  it('keeps an editor that was made when a page moves again', async () => {
    await open('Text')
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    const was = editor()
    await move(true)
    expect(editor()).toBe(was)
    await move(false)
    expect(editor()).toBe(was)
  })

  it('waits with its bars where the page may come to look otherwise', async () => {
    await open('Text[^1]\n\n[^1]: note')
    await settle(() => waiting() !== null, 'the placeholder')
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))))
    expect(editor()).toBeNull()
    expect(part('text')).toBeNull()
    await move(false)
    await settle(() => editor() !== null, 'the editor')
  })

  it('does not draw a long text again as it is left', async () => {
    await open('Text')
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    const { view, state } = editor()!.editor!
    const setProps = vi.spyOn(view, 'setProps')
    const dom = editor()!.firstChild
    await act(async () => void go(-1))
    // (Its views were not taken out of it, which draws all of it anew.)
    expect(setProps.mock.calls.filter(([props]) => 'nodeViews' in props)).toEqual([])
    expect(view.dom.firstChild).toBe(dom)
    expect(state.doc.textContent).toBe('Text')
    await vi.waitFor(() => expect(view.isDestroyed).toBe(true))
  })
})
