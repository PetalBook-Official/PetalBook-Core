// @vitest-environment jsdom
import { act } from 'react'
import { ScrollDown } from './scroll-down'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LayerFoot, PanelHead } from '@/components/ui/layerHead'
import { installDomShims, mount, settle } from '@/testing/harness'

// What scrolls in a window fades under its head, whatever stands between the two, and no window says so for itself.

beforeAll(installDomShims)
let page: Awaited<ReturnType<typeof mount>> | undefined
afterEach(async () => {
  await page?.unmount()
  page = undefined
  vi.restoreAllMocks()
})

const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
const head = () => document.querySelector<HTMLElement>('[data-slot="dialog-header"], [data-slot="panel-head"]')!
const fades = () => head().hasAttribute('data-scrolled')
const scroll = (el: Element, top: number) =>
  act(async () => {
    el.scrollTop = top
    el.dispatchEvent(new Event('scroll'))
  })
// jsdom lays nothing out: `top`, `bottom`, `left` and `right` of what is named.
function lay(boxes: [HTMLElement, { top: number; bottom: number; left?: number; right?: number }][]) {
  for (const [el, { top, bottom, left = 0, right = 400 }] of boxes) {
    el.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top)
    Object.defineProperty(el, 'offsetHeight', { value: bottom - top, configurable: true })
    Object.defineProperty(el, 'offsetWidth', { value: right - left, configurable: true })
  }
}

const dialog = (between: React.ReactNode, body: React.ReactNode) =>
  mount(
    <Dialog open>
      <DialogContent scroll>
        <DialogHeader>
          <DialogTitle>Head</DialogTitle>
        </DialogHeader>
        {between}
        {body}
      </DialogContent>
    </Dialog>,
    { fixtures: true },
  )

describe('what scrolls in a window', () => {
  it('fades where it begins, below a search field, a line of help or a form around it', async () => {
    page = await dialog(
      <input aria-label="search" />,
      <form>
        <p>help</p>
        <DialogBody data-testid="body">rows</DialogBody>
      </form>,
    )
    lay([
      [head(), { top: 0, bottom: 60 }],
      [at('body'), { top: 130, bottom: 500 }],
    ])
    expect(fades()).toBe(false)
    await scroll(at('body'), 40)
    expect(fades()).toBe(true)
    expect(head().style.getPropertyValue('--fade-gap')).toBe('70px')
    await scroll(at('body'), 0)
    expect(fades()).toBe(false)
  })

  it('no longer fades once it is taken away while scrolled', async () => {
    page = await dialog(null, <DialogBody data-testid="body">rows</DialogBody>)
    await scroll(at('body'), 40)
    expect(fades()).toBe(true)
    await act(async () => at('body').remove())
    await settle(() => !fades(), 'the fade to go')
  })

  it('follows what stands between the two as it grows', async () => {
    const seen: { el: Element; tell: () => void }[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        tell: () => void
        constructor(tell: () => void) {
          this.tell = tell
        }
        observe(el: Element) {
          seen.push({ el, tell: this.tell })
        }
        unobserve() {}
        disconnect() {}
      },
    )
    page = await dialog(<p data-testid="help">help</p>, <DialogBody data-testid="body">rows</DialogBody>)
    lay([
      [head(), { top: 0, bottom: 60 }],
      [at('body'), { top: 100, bottom: 500 }],
    ])
    await scroll(at('body'), 40)
    expect(head().style.getPropertyValue('--fade-gap')).toBe('40px')
    lay([[at('body'), { top: 180, bottom: 500 }]])
    await act(async () => seen.findLast(({ el }) => el === at('help'))!.tell())
    expect(head().style.getPropertyValue('--fade-gap')).toBe('120px')
    vi.unstubAllGlobals()
  })

  it('is still scrolled when another box beside it is back at its top, or was put away', async () => {
    page = await dialog(
      null,
      <>
        <DialogBody data-testid="one">rows</DialogBody>
        <DialogBody data-testid="two">rows</DialogBody>
      </>,
    )
    await scroll(at('one'), 40)
    await scroll(at('two'), 40)
    await scroll(at('two'), 0)
    expect(fades()).toBe(true)
    at('one').checkVisibility = () => false
    await scroll(at('two'), 0)
    expect(fades()).toBe(false)
    at('one').checkVisibility = () => true
    await scroll(at('two'), 0)
    expect(fades()).toBe(true)
    // (A list keeps its place, and is not seen, under what a search found.)
    at('one').checkVisibility = (o) => !o?.visibilityProperty
    await scroll(at('two'), 0)
    expect(fades()).toBe(false)
    at('one').checkVisibility = () => true
    await scroll(at('two'), 0)
    // Of two that are scrolled the upper one has it, in whatever order they were.
    lay([
      [head(), { top: 0, bottom: 60 }],
      [at('one'), { top: 300, bottom: 400 }],
      [at('two'), { top: 80, bottom: 200 }],
    ])
    await scroll(at('two'), 40)
    expect(head().style.getPropertyValue('--fade-gap')).toBe('20px')
  })

  it('fades under the title of a low window, where the head is no box', async () => {
    page = await dialog(null, <DialogBody data-testid="body">rows</DialogBody>)
    const title = document.querySelector<HTMLElement>('[data-slot="dialog-title"]')!
    lay([
      [head(), { top: 0, bottom: 0, right: 0 }],
      [title, { top: 10, bottom: 40, left: 200, right: 600 }],
      [at('body'), { top: 90, bottom: 400, left: 200, right: 600 }],
    ])
    await scroll(at('body'), 40)
    expect(fades()).toBe(true)
    expect(title.style.getPropertyValue('--fade-gap')).toBe('50px')
  })

  it('begins where the box does while the window is still growing', async () => {
    page = await dialog(null, <DialogBody data-testid="body">rows</DialogBody>)
    lay([
      [head(), { top: 0, bottom: 57, right: 380 }],
      [at('body'), { top: 95, bottom: 475, right: 380 }],
    ])
    Object.defineProperty(head(), 'offsetWidth', { value: 400, configurable: true })
    await scroll(at('body'), 40)
    expect(parseFloat(head().style.getPropertyValue('--fade-gap'))).toBeCloseTo(40)
  })

  it('is what goes under a head that stays, not what takes the head along', async () => {
    page = await dialog(null, <p>rows</p>)
    const window = head().parentElement!
    lay([[head(), { top: 0, bottom: 60 }]])
    await scroll(window, 40)
    expect(fades()).toBe(true)
    head().style.position = 'relative'
    await scroll(window, 40)
    expect(fades()).toBe(false)
  })

  it('is not a text field, a framed list, one column of two or a list that fades there by itself', async () => {
    page = await dialog(
      null,
      <div>
        <textarea data-testid="field" />
        <div data-testid="framed" style={{ borderTop: '1px solid' }} />
        <div style={{ borderTop: '1px solid' }}>
          <ul data-testid="within" />
        </div>
        <div data-testid="ground" style={{ backgroundColor: 'rgb(240, 240, 240)' }} />
        <ScrollDown both data-testid="own" />
        <div data-testid="column" />
      </div>,
    )
    lay([
      [head(), { top: 0, bottom: 60 }],
      [at('column'), { top: 80, bottom: 500, left: 0, right: 200 }],
    ])
    for (const id of ['field', 'framed', 'within', 'ground', 'own', 'column']) {
      await scroll(at(id), 40)
      expect(fades(), id).toBe(false)
    }
  })

  it('fades under the head of a panel as well', async () => {
    page = await mount(
      <aside>
        <PanelHead>
          <h2>Panel</h2>
        </PanelHead>
        <div data-testid="body">rows</div>
      </aside>,
      { fixtures: true },
    )
    await scroll(at('body'), 40)
    expect(fades()).toBe(true)
    await scroll(at('body'), 0)
    expect(fades()).toBe(false)
    // The page behind it is no part of it.
    document.documentElement.scrollTop = 200
    await act(async () => void document.dispatchEvent(new Event('scroll')))
    expect(fades()).toBe(false)
    document.documentElement.scrollTop = 0
  })
})

describe('a foot that stays at the bottom of what scrolls', () => {
  it('has a fade over it for as long as there is more under it', async () => {
    page = await mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Head</DialogTitle>
          <p>rows</p>
          <LayerFoot data-testid="foot">Done</LayerFoot>
        </DialogContent>
      </Dialog>,
      { fixtures: true },
    )
    const window = at('foot').closest<HTMLElement>('[data-layer]')!
    const over = () => at('foot').hasAttribute('data-over')
    expect(over()).toBe(false)
    Object.defineProperties(window, { scrollHeight: { value: 900 }, clientHeight: { value: 500 } })
    await scroll(window, 40)
    expect(over()).toBe(true)
    await scroll(window, 400)
    expect(over()).toBe(false)
  })
})

describe('a window', () => {
  const files = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>
  // The text of each file without its comments.
  const texts = Object.fromEntries(
    Object.entries(files).map(([file, text]) => [
      file,
      text.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, '').replace(/^\s*\/\/.*$/gm, ''),
    ]),
  )
  const WINDOW =
    'DialogContent|AlertDialogContent|SheetContent|PopoverContent|QuestionFrame|DialogPrimitive\\.Popup|aside'
  const COMPONENTS = /\/ui\/(dialog|alert-dialog|sheet|popover|layerHead|tooltip|context-menu|dropdown-menu)\.tsx$/
  // A component as it is written: in this file, or in the one file that gives it to others.
  const part = (text: string, name: string, only = '') => {
    const at = text.search(new RegExp(`${only}(function|const) ${name}\\b`))
    if (at < 0) return ''
    const rest = text.slice(at + 1)
    const end = rest.search(/\n(export )?(default )?(function|const [A-Z]|type|interface)\b/)
    return end < 0 ? rest : rest.slice(0, end)
  }
  const elsewhere = new Map<string, string>()
  for (const [file, text] of Object.entries(texts))
    if (!COMPONENTS.test(file))
      for (const [, name] of text.matchAll(/export (?:default )?(?:function|const) ([A-Z]\w*)/g))
        elsewhere.set(name!, part(text, name!, 'export (?:default )?'))
  // (A window in a window has a head for itself.)
  const alone = (text: string) => text.replace(new RegExp(`<(${WINDOW})\\b[\\s\\S]*?</\\1>`, 'g'), '')
  const given = (text: string, at: number) =>
    /\{children[}(]/.test(text.slice(at, text.indexOf('</PopoverContent>', at) >>> 0))
  // What a window holds, with the components that are in it.
  const holds = (text: string, at: number, name?: string) => {
    const end = name ? text.indexOf(`</${name}>`, at) : -1
    let all = text.slice(at, at + 1) + alone(text.slice(at + 1, end < 0 ? undefined : end))
    const seen = new Set<string>()
    for (let depth = 0; depth < 4; depth++)
      for (const [, a, b] of all.matchAll(/<([A-Z]\w*)|\{(\w+)\}/g)) {
        const used = a ?? b
        if (seen.has(used)) continue
        seen.add(used)
        all += alone(part(text, used) || (a && elsewhere.get(a)) || '')
      }
    return all
  }
  // The windows that are written in a file: a dialog, a sheet, a panel at the side, what says itself that it is a dialog,
  // and a popover in which something scrolls, or whose content is given to it.
  const windowsIn = (text: string) =>
    [...text.matchAll(new RegExp(`<(${WINDOW})\\b|(?<!\\[)\\brole=(?:\\{[^}]*)?["']dialog["']`, 'g'))]
      .map((m) => ({ name: m[1], holds: holds(text, m.index, m[1]), given: given(text, m.index) }))
      .filter(
        (w) => w.name !== 'PopoverContent' || /overflow-(y-)?(auto|scroll)\b|<ScrollDown\b/.test(w.holds) || w.given,
      )
  const hasHead = (held: string) =>
    /<(DialogHeader|AlertDialogHeader|SheetHeader|PanelHead|OverList)\b|\bpb-fade-under\b/.test(held)
  const WITHOUT: Record<string, string> = {
    '/src/components/search/SearchDialog.tsx': 'has bars of its own: with a line for a mouse, a bar-strip for a finger',
    '/src/components/search/SearchDialog.tsx 2': 'the column beside the answers scrolls as a whole',
    '/src/components/search/FilterChips.tsx': 'the frame of a chip: what it is given has the OverList',
    '/src/components/settings/SettingsRoute.tsx':
      'has the bar of a page, with a line for a mouse (bars.css for a finger)',
    '/src/components/todos/ReminderPicker.tsx': 'scrolls as a whole, and its title with it',
    '/src/components/ui/list-toolbar.tsx': 'some lines of help: nothing scrolls',
    '/src/components/admin/ReportsPanel.tsx': 'the head is in ReportDetail',
    '/src/components/ui/question.tsx': 'the frame of a question: its callers give it the head',
    '/src/components/reading/StaticBody.tsx': 'a footnote of the text',
    '/src/components/skeletons.tsx': 'the shape of a page that is being read',
    '/src/components/admin/announcements/DraftEditor.tsx': 'the preview beside the form, a part of the page',
    '/src/components/admin/announcements/DraftEditor.tsx 2': 'a list with nothing over it',
    '/src/components/history/HistoryMode.tsx': 'the column of versions scrolls with its title',
    '/src/components/peek/PeekPanel.tsx': 'a page with the bar of a page',
    '/src/components/editor/SaveIndicator.tsx': 'scrolls as a whole: nothing in it stays',
    '/src/components/files/FilterBar.tsx': 'scrolls as a whole, and a long list of choices fades at both ends',
    '/src/components/views/ViewTools.tsx': 'scrolls as a whole: nothing in it stays',
  }

  it('has a head that fades what scrolls in it', () => {
    const windows = Object.entries(texts)
      .filter(([file]) => !COMPONENTS.test(file))
      .flatMap(([file, text]) => windowsIn(text).map((w) => ({ file, ...w })))
    expect(windows.length).toBeGreaterThan(80)
    const bare: string[] = []
    for (const { file } of windows.filter((w) => !hasHead(w.holds))) {
      const n = bare.filter((f) => f.split(' ')[0] === file).length
      bare.push(n ? `${file} ${n + 1}` : file)
    }
    // A new one here: give the window a DialogHeader, a SheetHeader or a PanelHead, or an OverList over what scrolls.
    expect(bare.sort()).toEqual(Object.keys(WITHOUT).sort())
    expect(files['/src/components/admin/reports/ReportDetail.tsx']).toMatch(/<DialogHeader\b/)
    expect(part(texts['/src/components/search/FilterChips.tsx']!, 'FilterInput')).toMatch(/<OverList\b/)
  })

  // Every box that scrolls by itself fades out where there is more below: it is a ScrollDown, or has the class of one.
  // One with a frame (`border`) or a ground of its own ends there.
  const CUT: Record<string, [number, string]> = {
    // The whole window scrolls, and nothing in it stays at the bottom.
    '/src/components/admin/manage/moveParts.tsx': [1, 'a dialog as a whole'],
    '/src/components/admin/traffic/TrafficDrawer.tsx': [1, 'a sheet as a whole'],
    '/src/components/admin/usage/UsageDrawer.tsx': [1, 'a sheet as a whole'],
    '/src/components/todos/ReminderPicker.tsx': [2, 'a sheet and a popover as a whole'],
    '/src/components/editor/SaveIndicator.tsx': [1, 'a popover as a whole'],
    '/src/components/files/FilterBar.tsx': [1, 'a popover as a whole; its lists fade'],
    '/src/components/views/ViewTools.tsx': [1, 'a popover as a whole'],
    '/src/components/icons/IconPickerBody.tsx': [1, 'the picker as a whole, in a low window'],
    // A menu ends at the edge of its own box.
    '/src/components/admin/daily/OptionMulti.tsx': [1, 'a menu'],
    '/src/components/editor/ChipInput.tsx': [1, 'the list of a field'],
    '/src/components/editor/KeyboardBar.tsx': [1, 'the panel in place of the keyboard'],
    '/src/components/editor/PageLinkPicker.tsx': [1, 'the list of a field'],
    '/src/components/editor/slash/SlashMenu.tsx': [1, 'a menu'],
    // A page, a column of one, or the bar of one.
    '/src/components/board/BoardView.tsx': [1, 'a column of the board'],
    '/src/components/editor/EditorSession.tsx': [3, 'the page, and the source beside it'],
    '/src/components/history/HistoryMode.tsx': [1, 'the column of versions'],
    '/src/components/shared/SharedEditor.tsx': [1, 'the page'],
    '/src/source/SourceEditor.tsx': [1, 'the source of the page'],
    '/src/components/settings/SettingsList.tsx': [1, 'the page'],
    '/src/components/settings/SettingsRoute.tsx': [1, 'the page'],
    '/src/components/search/SearchDialog.tsx': [2, 'has bars with a line, as a page'],
    // A text field, and a few lines that hardly ever scroll.
    '/src/components/admin/AttachmentTypes.tsx': [1, 'a text field'],
    '/src/components/home/QuickNote.tsx': [1, 'a text field'],
    '/src/components/layout/NoteForm.tsx': [1, 'a text field'],
    '/src/components/RescuedTexts.tsx': [1, 'the notes at the corner of the window'],
    '/src/components/admin/announcements/SendDialog.tsx': [1, 'names within a line'],
    '/src/components/editor/ConflictVersion.tsx': [1, 'the title of a version, over its framed text'],
    '/src/components/sharing/PagePeople.tsx': [1, 'the words of a refusal'],
    '/src/components/sharing/ShareDialog.tsx': [1, 'the words of a refusal'],
  }
  const SCROLLS = /(?<![\w-])overflow-(?:y-)?(?:auto|scroll)\b/g
  const countOf = (text: string, what: RegExp) => [...text.matchAll(what)].length
  // All of them but those in a string that has the frame as well, whatever the string is given besides.
  const cutIn = (text: string) =>
    countOf(text, SCROLLS) +
    countOf(text, /\boverflowY?: ["'](?:auto|scroll)["']/g) -
    [...text.matchAll(/className="([^"]*)"|"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)]
      .map(([, ...of]) => of.join('').replace(/\$\{[^}]*\}/g, ' '))
      .filter((css) => /(^|\s)(border|bg-muted(?!\/0\b)\S*)(\s|$)/.test(css) && !/\bborder-transparent\b/.test(css))
      .reduce((n, css) => n + countOf(css, SCROLLS), 0)

  it('fades out where there is more below, in whatever scrolls by itself', () => {
    const cut = Object.keys(texts)
      .filter((file) => !COMPONENTS.test(file) && cutIn(texts[file]!) > 0)
      .map((file) => [file, cutIn(texts[file]!)])
    // A new one here: make it a ScrollDown (ui/scroll-down), or say why it may be cut.
    expect(Object.fromEntries(cut)).toEqual(Object.fromEntries(Object.entries(CUT).map(([file, [n]]) => [file, n])))
    for (const css of [
      'max-h-40 overflow-y-auto',
      'max-h-40 overflow-y-scroll',
      'max-h-40\n overflow-auto',
      'overflow-y-auto border border-transparent',
      'overflow-y-auto border-transparent border',
      'overflow-y-auto bg-muted/0',
    ])
      expect(cutIn(`<ul className="${css}">`), css).toBe(1)
    expect(cutIn("<ul style={{ overflowY: 'auto' }}>")).toBe(1)
    expect(cutIn("<ul className={`a ${long ? `max-h-40 overflow-y-auto` : ''}`}>")).toBe(1)
    expect(cutIn("<ul className={`${on ? 'x border y' : ''} overflow-y-auto`}>")).toBe(1)
    expect(cutIn('<ul className="max-h-40 overflow-y-auto rounded-lg border">')).toBe(0)
    expect(cutIn('<ul className="max-h-40 overflow-y-auto bg-muted/40">')).toBe(0)
  })

  it('has a foot of its own only as a LayerFoot, which fades what goes on under it', () => {
    const own = Object.keys(texts).filter((file) => /\bsticky[^"'`\n]* -?bottom-/.test(texts[file]!))
    expect(own.sort()).toEqual(
      [
        // The bar of a page.
        '/src/components/admin/announcements/DraftEditor.tsx',
        // The button in a text field.
        '/src/components/ui/multi-line.tsx',
        // A capsule that floats.
        '/src/components/ui/floating-bar.tsx',
        '/src/components/ui/layerHead.tsx',
      ].sort(),
    )
  })

  it('is found also where its content is a component of its own', () => {
    const bell = texts['/src/components/notifications/NotificationBell.tsx']
    const found = (text: string) => windowsIn(text).map((w) => hasHead(w.holds))
    expect(found(bell)).toEqual([true])
    expect(found(bell.replaceAll('PanelHead', 'div'))).toEqual([false])
  })

  it('is not taken to have the head of another window, or one that is only spoken of', () => {
    const found = (text: string) => windowsIn(text).map((w) => hasHead(w.holds))
    const inner = 'function B() { return <DialogContent><DialogHeader /></DialogContent> }'
    expect(found(`function A() { return <DialogContent><h2 /><B /></DialogContent> }\n${inner}`)).toEqual([false, true])
    expect(found('<DialogPrimitive.Popup><h2 /></DialogPrimitive.Popup>')).toEqual([false])
    expect(found('<PopoverContent><h2 /><PickOrType /></PopoverContent>')).toEqual([false])
    expect(Object.values(texts).some((text) => text.includes('/* '))).toBe(false)
  })

  it('draws no line under it, which the fade stands for', () => {
    const lined = Object.entries(files)
      .filter(([, text]) => /<(DialogHeader|SheetHeader|PanelHead)\b[^>]*\bborder-b\b/.test(text))
      .map(([file]) => file)
    expect(lined).toEqual([])
  })
})
