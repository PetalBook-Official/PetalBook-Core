// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { useNavigate, type NavigateFunction } from 'react-router'
import type { Editor } from '@tiptap/core'
import { EditorView } from '@tiptap/pm/view'
import { spaceApi } from '@/api/client'
import { keys, noteMade, useActiveSpace } from '@/api/hooks'
import { saveMode } from '@/source/editMode'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'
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
    vi.restoreAllMocks()
  })
  function List() {
    go = useNavigate()
    // The app around a page has read the spaces.
    return useActiveSpace().resolving ? null : <p data-slot="list" />
  }
  function Open() {
    go = useNavigate()
    return <PageEditor />
  }
  interface Scene {
    typed?: boolean
    role?: 'editor' | 'viewer'
    // The page is not read before this.
    until?: Promise<unknown>
    // ... and no later read of it either: what this gives at each one.
    gate?: () => Promise<unknown> | undefined
    // What a listing says of the page besides its title.
    listed?: Record<string, unknown>
    prepare?: (space: ReturnType<typeof sharedSpace>, id: string, rev: string, user: string) => void
  }
  const open = async (body: string, meta: Record<string, unknown> = {}, scene: Scene = {}) => {
    const { typed = false, role = 'editor', until, gate, listed = {}, prepare } = scene
    let space = ''
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      delay: (method, url) => (method === 'GET' && url.endsWith(`/pages/${id}`) ? (gate?.() ?? until ?? 0) : 0),
      entries: (fx) => {
        const shared = sharedSpace(fx.data, 'editor')
        space = shared.info.id
        if (typed)
          shared.types.push({
            name: 'plan',
            title: '计划',
            rev: '1',
            fields: [{ key: 'status', title: '状态', kind: 'select', options: ['计划', '完成'] }],
          })
        const made = fx.on(space)('POST', '/pages', { folder: 'Notes', meta: { title: '当前页', ...meta }, body })
        id = (made.body as { id: string }).id
        if (role === 'viewer') Object.assign(shared.info, { role, directRole: role, permissions: ['read'] })
        prepare?.(shared, id, (made.body as { rev: string }).rev, fx.data.auth.signedIn!)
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
    m.qc.setQueryData([...keys.space(space), 'a list'], [{ id, folder: 'Notes', title: '当前页', ...listed }])
    slide.on = true
    await act(async () => void go(`/s/${space}/p/${id}`))
  }
  const editor = () => document.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')
  const waiting = () => document.querySelector('[data-skeleton="editor"]')
  const part = (name: string) => document.querySelector(`[data-same^="${name}|${id}|"]`)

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

  it('opens its editor at the place of the text that was tapped meanwhile, with what was typed since', async () => {
    const asked = vi
      .spyOn(EditorView.prototype, 'posAtCoords')
      .mockImplementation(({ left, top }) => (left === 40 && top === 30 ? { pos: 6, inside: 0, affinity: 1 } : null))
    await open('First line\n\nSecond line')
    await settle(() => part('text') !== null, 'the still page')
    const tap = () =>
      part('text')!.parentElement!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 40, clientY: 30 }),
      )
    await act(async () => void tap())
    // The keyboard comes with the press, for a field that is there for that long.
    const held = document.activeElement as HTMLTextAreaElement
    expect(held.tagName).toBe('TEXTAREA')
    await act(async () => void tap())
    expect(document.querySelectorAll('[data-slot="still-field"]')).toHaveLength(1)
    ;(document.activeElement as HTMLTextAreaElement).value = '<b>'
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    await settle(() => document.activeElement === editor(), 'the focus in the text')
    expect(asked).toHaveBeenCalledTimes(1)
    expect(editor()!.textContent).toBe('First<b> lineSecond line')
    expect(editor()!.editor!.state.selection.from).toBe(9)
    expect(document.querySelector('[data-slot="still-field"]')).toBeNull()
    asked.mockRestore()
  })

  it('takes no focus where nothing was tapped, and leaves nothing behind when it is left first', async () => {
    await open('Text')
    await settle(() => part('text') !== null, 'the still page')
    await act(async () => part('text')!.parentElement!.click())
    expect(document.querySelector('[data-slot="still-field"]')).not.toBeNull()
    await act(async () => void go(-1))
    await settle(() => document.querySelector('[data-slot="list"]') !== null, 'the list')
    expect(document.querySelector('[data-slot="still-field"]')).toBeNull()
    await m!.unmount()
    await open('Text')
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(document.activeElement).not.toBe(editor())
  })

  it('shows the properties of its type and its text, once both can be drawn', async () => {
    await open('First line', { type: 'plan', status: '计划' }, { typed: true })
    await settle(() => part('text') !== null, 'the still page')
    expect(editor()).toBeNull()
    const panel = part('fields')!.querySelector('[data-slot="property-panel"]')!
    expect(panel.querySelector('[aria-busy], [data-placeholder]')).toBeNull()
    const fields = [...panel.querySelectorAll('[data-field]')].map((el) => el.getAttribute('data-field'))
    expect(fields.length).toBeGreaterThan(0)
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    const now = part('fields')!.querySelector('[data-slot="property-panel"]')!
    expect([...now.querySelectorAll('[data-field]')].map((el) => el.getAttribute('data-field'))).toEqual(fields)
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

  // --- its buttons ---
  const phone = () =>
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (media: string) =>
        ({
          matches: media.includes('767') || (media.includes('coarse') && !media.includes('min-width')),
          media,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    )
  // Everything of the bar and of the row above the title that can be seen, as it is drawn.
  const look = (el: Element) => {
    const c = el.cloneNode(true) as Element
    // (The bell of the reminders is for a wider window.)
    c.querySelectorAll('[class*="max-md:hidden"]').forEach((x) => x.remove())
    const lines = [c, ...c.querySelectorAll('*')].map((x) => {
      const said = ['class', 'aria-label', 'aria-pressed', 'disabled', 'd']
        // (Whether there is a draft is known once the page has been read; the icon is the same.)
        .filter((a) => !(a === 'aria-label' && x.matches('[data-slot="save-state"]')))
        .map((a) => `${a}=${x.getAttribute(a)?.trim()}`)
      return [x.tagName, ...said, x.children.length ? '' : x.textContent].join(' ')
    })
    return lines
  }
  const drawn = () => ({
    actions: look(document.querySelector('[data-slot="bar-actions"]')!),
    name: look(document.querySelector('[data-slot="bar-name"]')!),
    row: look(document.querySelector(`[data-same^="row|${id}|"]`)!),
  })
  const labels = (within: string) =>
    [...document.querySelectorAll(`${within} button`)].map((b) => b.getAttribute('aria-label') ?? b.textContent)
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('button')].filter(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
    )
  const held = () => {
    let let_go = () => {}
    const until = new Promise<void>((r) => (let_go = r))
    return { until, let_go: () => act(async () => let_go()) }
  }

  describe.each<[string, Record<string, unknown>, Scene]>([
    ['a page', {}, {}],
    ['one with an icon', { icon: 'box' }, { listed: { icon: 'box' } }],
    ['one with a cover', { cover: '/assets/a.png' }, { listed: { cover: '/assets/a.png' } }],
    ['one that may only be read', {}, { role: 'viewer' }],
  ])('%s', (_, meta, scene) => {
    it('has every button of its bar and of its head before it has been read, as the editor has them', async () => {
      phone()
      const { until, let_go } = held()
      await open('Text', meta, { ...scene, until })
      expect(waiting()).not.toBeNull()
      const first = drawn()
      expect(labels('[data-slot="bar-actions"]')).toContain(t.editor.more)
      await let_go()
      await settle(() => part('text') !== null, 'the still page')
      expect(drawn()).toEqual(first)
      const cover = document.querySelector('[data-slot="cover-banner"]')
      const still = cover && look(cover)
      await move(false)
      await settle(() => editor() !== null, 'the editor')
      expect(drawn()).toEqual(first)
      const now = document.querySelector('[data-slot="cover-banner"]')
      expect(now && look(now)).toEqual(still)
      // Once each, for who has them read out.
      expect(button(t.editor.more)).toHaveLength(1)
    })
  })

  // A finger leaves its hover on what comes under it: the quiet buttons would turn darker as the editor takes over.
  it('has the quiet buttons of its head as pale with the editor as before, whatever a finger left on it', async () => {
    phone()
    await open('Text')
    const quiet = () => [...document.querySelectorAll('[data-slot="add-icon"], [data-slot="add-cover"]')]
    const pale = () => {
      expect(quiet()).toHaveLength(2)
      for (const b of quiet()) {
        expect(b.closest('.group\\/title')).not.toBeNull()
        expect(b.className).toContain('pointer-coarse:opacity-')
        expect(b.className).toContain('pointer-fine:[.group\\/title:hover_&]:opacity-100')
        expect(b.className).not.toMatch(/(^|\s)\[\.group/)
      }
    }
    pale()
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    pale()
  })

  it('names the page in its bar from the first frame where the text is shown as Markdown', async () => {
    phone()
    saveMode('source')
    await open('Text', {}, { until: new Promise(() => {}) })
    const name = document.querySelector('[data-slot="bar-page-title"]')!
    expect(name.querySelector('.invisible')).toBeNull()
    expect(name.textContent).toBe('当前页')
    expect(button(t.modes.label)).toHaveLength(1)
    saveMode('rich')
  })

  it('says of a page that may only be read that it is, and offers nothing that changes it', async () => {
    phone()
    await open('Text', {}, { role: 'viewer', until: new Promise(() => {}) })
    expect(document.querySelector('[data-slot="bar-status"]')!.textContent).toBe(t.permissions.readOnly)
    expect(document.querySelector('[data-slot="save-state"]')).toBeNull()
    expect(button(onButton(t.icons.menu))).toEqual([])
    expect(button(onButton(t.cover.add))).toEqual([])
  })

  it('has the save state, and above the text nothing to change, for a page that lets a reader of the space edit it', async () => {
    phone()
    await open(
      'Text',
      {},
      {
        role: 'viewer',
        prepare: (s, page, _, user) =>
          void (s.pageSharing = { [page]: { access: 'edit', people: [{ user, access: 'edit' }] } as never }),
      },
    )
    await settle(() => document.querySelector('[data-slot="save-state"]') !== null, 'that it may be edited')
    expect(document.querySelector('[data-slot="bar-status"]')).toBeNull()
    expect(button(onButton(t.cover.add))).toEqual([])
    const first = drawn()
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(drawn()).toEqual(first)
  })

  it('says neither where only the page itself can tell, and then what is so', async () => {
    phone()
    const over = { quota: 'bytes', scope: 'person', limit: 1, used: 2 } as never
    const { until, let_go } = held()
    await open('Text', {}, { until, prepare: (s) => void (s.info.readOnly = over) })
    expect(button(t.editor.more)).toHaveLength(1)
    expect(document.querySelector('[data-slot="bar-status"]')).toBeNull()
    expect(document.querySelector('[data-slot="save-state"]')).toBeNull()
    await let_go()
    await settle(() => document.querySelector('[data-slot="bar-status"]') !== null, 'that it may only be read')
    const first = drawn()
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(drawn()).toEqual(first)
  })

  it.each([
    ['a draft', false, 'cloud-check'],
    ['a draft that others were quicker than', true, 'cloud-alert'],
  ])('has them for a page with %s too, whose text is not shown yet', async (_, stale, icon) => {
    phone()
    const now = Date.now()
    const draft = { version: 'v1', meta: { title: '草稿的标题' }, body: 'Draft', updated: now, first: now }
    await open(
      'Text',
      {},
      {
        prepare: (s, page, rev) => void (s.drafts[page] = { ...draft, baseRev: stale ? 'r0' : rev }),
      },
    )
    await settle(() => document.querySelector('.pb-title')?.textContent === '草稿的标题', 'the title of the draft')
    expect(part('text')).toBeNull()
    const first = drawn()
    expect(button(onButton(t.cover.add))).toHaveLength(1)
    expect(document.querySelector('[data-slot="save-state"]')!.getAttribute('data-icon')).toBe(icon)
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(drawn()).toEqual(first)
  })

  it('has them for a page that has just been made, with the words of an empty one', async () => {
    phone()
    await open('')
    slide.on = false
    await act(async () => void go(-1))
    slide.on = true
    const space = m!.fx.data.spaces.at(-1)!.info.id
    const made = await act(async () => spaceApi(space).createPage({ folder: 'Notes', meta: {}, body: '' }))
    noteMade(space, made)
    id = made.id
    await act(async () => void go(`/s/${space}/p/${id}`))
    expect(document.querySelector('.pb-title')!.textContent).toBe(t.editor.titlePlaceholder)
    const first = drawn()
    await settle(() => part('text') !== null, 'the still page')
    expect(part('text')!.textContent).toBe(t.editor.bodyPlaceholder)
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(drawn()).toEqual(first)
  })

  it('does what was pressed meanwhile once the editor is there: the last of it, and once', async () => {
    phone()
    await open('Text')
    await settle(() => part('text') !== null, 'the still page')
    await act(async () => button(onButton(t.cover.add))[0]!.click())
    await act(async () => button(t.editor.more)[0]!.click())
    await act(async () => button(t.editor.more)[0]!.click())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await move(false)
    await settle(() => document.querySelector('[role="dialog"]') !== null, 'the menu')
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(t.pageMenu.label)
  })

  it('forgets what was pressed when the page is left, and when the text is tapped after it', async () => {
    phone()
    await open('Text')
    await settle(() => part('text') !== null, 'the still page')
    await act(async () => button(t.editor.more)[0]!.click())
    await act(async () => part('text')!.parentElement!.click())
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('takes a press on the star at once, and says when that failed though the editor has come', async () => {
    phone()
    await open('Text')
    await settle(() => part('text') !== null, 'the still page')
    await act(async () => button(t.fav.addPage)[0]!.click())
    expect(button(t.fav.removePage)).toHaveLength(1)
    await move(false)
    await settle(() => editor() !== null, 'the editor')
    expect(button(t.fav.removePage)).toHaveLength(1)
    await settle(() => document.body.textContent!.includes(t.fav.added), 'the word that it is one')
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

  // --- tapped while the bars are there ---
  describe('a tap in the text before it is read', () => {
    const bars = () => document.querySelector<HTMLElement>('[data-skeleton="editor"] [data-pressable]')
    const field = () => document.querySelector<HTMLTextAreaElement>('[data-slot="still-field"]')
    const tap = (clientX: number, clientY: number) =>
      act(async () => void bars()!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY })))
    const read = async (let_go: () => Promise<void>) => {
      await let_go()
      await move(false)
      await settle(() => editor() !== null, 'the editor')
    }

    it('is kept: the editor opens with the caret there, and with what was typed since', async () => {
      const asked = vi.spyOn(EditorView.prototype, 'posAtCoords').mockReturnValue({ pos: 6, inside: 0, affinity: 1 })
      const { until, let_go } = held()
      await open('First line\n\nSecond line', {}, { until })
      await tap(40, 30)
      expect(document.activeElement).toBe(field())
      field()!.value = '<b>'
      await read(let_go)
      await settle(() => document.activeElement === editor(), 'the focus in the text')
      expect(asked).toHaveBeenCalledWith({ left: 40, top: 30 })
      expect(editor()!.textContent).toBe('First<b> lineSecond line')
    })

    // What the page is measured at: the text of the editor, 300 by 40, at the top left of the window.
    const measured = () => {
      const real = Element.prototype.getBoundingClientRect
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return this.matches('.ProseMirror') ? new DOMRect(0, 0, 300, 40) : real.call(this)
      })
    }

    it('below a short text puts the caret at its end, and beside it at the nearest place', async () => {
      const asked = vi.spyOn(EditorView.prototype, 'posAtCoords').mockReturnValue({ pos: 3, inside: 0, affinity: 1 })
      measured()
      let held_ = held()
      await open('Short', {}, { until: held_.until })
      await tap(20, 500)
      await read(held_.let_go)
      await settle(() => document.activeElement === editor(), 'the focus in the text')
      expect(editor()!.editor!.state.selection.from).toBe(6)
      await m!.unmount()
      slide.on = false
      held_ = held()
      await open('Short', {}, { until: held_.until })
      await tap(900, 20)
      await read(held_.let_go)
      await settle(() => document.activeElement === editor(), 'the focus in the text')
      expect(asked).toHaveBeenLastCalledWith({ left: 299, top: 20 })
      expect(editor()!.editor!.state.selection.from).toBe(3)
    })

    it('is taken for the place on the screen where the page has been scrolled since', async () => {
      const asked = vi.spyOn(EditorView.prototype, 'posAtCoords').mockReturnValue({ pos: 1, inside: 0, affinity: 1 })
      const real = Element.prototype.getBoundingClientRect
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('[data-pressable]')) return new DOMRect(0, 100, 300, 100)
        return this.matches('.ProseMirror') ? new DOMRect(0, 10, 300, 400) : real.call(this)
      })
      const { until, let_go } = held()
      await open('Text', {}, { until })
      await tap(40, 130)
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(200)
      await read(let_go)
      expect(asked).toHaveBeenCalledWith({ left: 40, top: 130 })
    })

    it('is forgotten when the person has gone on to something else', async () => {
      const asked = vi.spyOn(EditorView.prototype, 'posAtCoords')
      const { until, let_go } = held()
      await open('Text', {}, { until })
      await tap(40, 30)
      const other = document.body.appendChild(document.createElement('input'))
      other.focus()
      await read(let_go)
      expect(asked).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(other)
      expect(field()).toBeNull()
      other.remove()
    })

    it('is nothing to who may only read, and where that is not known', async () => {
      await open('Text', {}, { role: 'viewer', until: new Promise(() => {}) })
      expect(waiting()).not.toBeNull()
      expect(bars()).toBeNull()
    })
  })

  // --- opened again ---
  describe('a page that was open a moment ago', () => {
    let hold: Promise<void> | undefined
    let release = () => {}
    const holdReads = () => void (hold = new Promise<void>((r) => (release = r)))
    const release_ = () => act(async () => release())
    beforeEach(() => void (hold = undefined))
    const space = () => m!.fx.data.spaces.at(-1)!.info.id
    const openAgain = () => act(async () => void go(`/s/${space()}/p/${id}`))
    const leave = async () => {
      await act(async () => void go(-1))
      await settle(() => document.querySelector('[data-slot="list"]') !== null, 'the list')
      await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
    }
    const first = async (body: string) => {
      await open(body, {}, { gate: () => hold })
      await move(false)
      await settle(() => editor() !== null, 'the editor')
    }
    const changeElsewhere = (body: string) => {
      const on = m!.fx.on(space())
      const page = on('GET', `/pages/${id}`).body as { rev: string; meta: object }
      expect(on('PUT', `/pages/${id}`, { baseRev: page.rev, meta: page.meta, body }).status).toBe(200)
    }

    it('shows its text at once, and has its editor from a read of its own', async () => {
      await first('Old words')
      await leave()
      changeElsewhere('New words\n')
      holdReads()
      slide.on = false
      await openAgain()
      expect(part('text')!.textContent).toBe('Old words')
      expect(editor()).toBeNull()
      // It is not waited for: nothing holds it back.
      expect(parseFloat((waiting() as HTMLElement).style.getPropertyValue('--pb-late'))).toBeLessThanOrEqual(0)
      await release_()
      await settle(() => editor() !== null, 'the editor')
      expect(editor()!.textContent).toBe('New words')
    })

    it('does not show the text from before what was written there', async () => {
      await first('Old words')
      await act(async () => void editor()!.editor!.commands.insertContentAt(1, 'Very '))
      holdReads()
      await leave()
      slide.on = false
      await openAgain()
      expect(part('text')?.textContent ?? '').not.toBe('Old words')
      await settle(() => part('text') === null || part('text')!.textContent === 'Very Old words', 'no old text')
      await release_()
      await settle(() => editor() !== null, 'the editor')
      expect(editor()!.textContent).toBe('Very Old words')
    })

    it('shows nothing of it to who has read nothing themselves', async () => {
      await first('Old words')
      await leave()
      await m!.unmount()
      holdReads()
      slide.on = false
      await open('Old words', {}, { gate: () => hold })
      expect(waiting()).not.toBeNull()
      expect(part('text')).toBeNull()
      await release_()
    })
  })
})
