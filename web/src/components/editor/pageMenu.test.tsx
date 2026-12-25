// @vitest-environment jsdom
import { act, useRef } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sharedSpace } from '@/api/fixtures/data/model'
import { EditorHost } from '@/components/editor/EditorHost'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { tmo } from '@/i18n/moderation'
import { ttd } from '@/i18n/todos'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { onButton } from '@/i18n/menuWords'
import {
  byLabel,
  click,
  locationState,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { closeEditorPage, editorOf, installPageShims, openEditorPage } from './editorPageKit'
import { SHELL_ATTR } from './keyboardShell'
import { installFakeShell } from '@/testing/fakeShell'
import { expectCompactHit } from '@/testing/touch'

// The page's "…" menu: a list of actions that can be searched, with the size and the dates of the page under it. It is
// a combobox over a listbox, in a popover on a computer and a sheet from the bottom on a phone. jsdom has no media
// queries, no layout and no keyboard: each is stood in for where a test needs it.

beforeAll(installPageShims)
beforeEach(() => localStorage.clear())

// What the screen is: `phone` is under 768 px wide, `fine` is a pointer that hovers and is precise.
function screen({ phone = false, fine = true }: { phone?: boolean; fine?: boolean } = {}) {
  const real = window.matchMedia
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width: 767px') ? phone : query.includes('pointer: fine') ? fine : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  return () => void (window.matchMedia = real)
}

// jsdom does no layout: what the top bar measures is made up from the step it is on, so that it is as narrow as it
// can be (every control folded into the menu) or as wide.
function barWidth(need: number[], room: number) {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' ? need[Number(this.dataset.fold ?? 0)] : 0
  })
  const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'HEADER' ? room : 0
  })
  return () => {
    scroll.mockRestore()
    client.mockRestore()
  }
}

let restore: Array<() => void> = []
let peeked: FxMounted | undefined
afterEach(async () => {
  restore.forEach((f) => f())
  restore = []
  vi.restoreAllMocks()
  await closeEditorPage()
  await peeked?.unmount()
  peeked = undefined
})

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const all = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel))
const trigger = () => byLabel(t.editor.more)!
const dialog = () => q('[role="dialog"]')
// (The page has comboboxes of its own, the tags and the properties: this is the one in the menu.)
const field = () => q<HTMLInputElement>('[data-slot="action-menu"] input[role="combobox"]')!
const options = () => all('[data-slot="action-menu"] [role="option"]')
const labels = () => options().map((o) => o.textContent?.trim())
const activeText = () => {
  const id = field().getAttribute('aria-activedescendant')
  return id ? document.getElementById(id)?.textContent?.trim() : null
}
const open = async () => {
  await click(trigger())
  await settle(() => field() !== null, 'the page menu')
}
const typeInto = (text: string) => type(field(), text)
const key = (k: string) => press(field(), k)
const closed = () => settle(() => dialog() === null, 'the menu closed')

// The page-width row says the width the page has beside its label (the menu's own text is both).
const widthRow = t.pageWidth.menu + t.pageWidth.standard

describe('the page menu on a computer', () => {
  beforeEach(() => void restore.push(screen()))

  it('is a dialog with a search field and a list of the actions that apply, in order', async () => {
    await openEditorPage('正文')
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog')
    await open()
    expect(dialog()!.getAttribute('aria-labelledby')).not.toBeNull()
    expect(document.getElementById(dialog()!.getAttribute('aria-labelledby')!)!.textContent).toBe(t.pageMenu.label)
    const f = field()
    const list = q('[data-slot="action-menu"] [role="listbox"]')!
    expect(f.getAttribute('aria-controls')).toBe(list.id)
    expect(f.getAttribute('aria-autocomplete')).toBe('list')
    expect(f.getAttribute('aria-label')).toBe(t.pageMenu.search)
    // The bar has room, so what it shows itself is not in the list (no star, no backlinks, no save).
    expect(labels()).toEqual([
      tsh.share,
      t.history.open,
      t.pins.pin,
      t.icons.menu,
      t.cover.add,
      widthRow,
      t.exporting.menu,
      t.editor.move,
      tmo.report.page,
      t.editor.delete,
    ])
    expect(list.querySelectorAll('[role="option"]').length).toBe(10)
    // Nothing is active until the arrows or a query say so.
    expect(f.getAttribute('aria-activedescendant')).toBeNull()
    // The delete is last, alone, in its own color.
    expect(options().at(-1)!.className).toContain('text-destructive')
    expect(options().at(-1)!.parentElement!.className).toContain('border-t')
  })

  it('has the field focused', async () => {
    await openEditorPage('正文')
    await open()
    await settle(() => document.activeElement === field(), 'the field focused')
  })

  it('finds an action by its label and by its keywords, in either language', async () => {
    await openEditorPage('正文')
    await open()
    await typeInto('移动')
    expect(labels()).toEqual([t.editor.move])
    // (The delete is found by "remove", which has "move" in it.)
    await typeInto('MOVE')
    expect(labels()).toEqual([t.editor.move, t.editor.delete])
    await typeInto('relocate')
    expect(labels()).toEqual([t.editor.move])
    await typeInto('folder')
    expect(labels()).toEqual([t.editor.move])
    await typeInto('trash')
    expect(labels()).toEqual([t.editor.delete])
    await typeInto('History')
    expect(labels()).toEqual([t.history.open])
    await typeInto('版本')
    expect(labels()).toEqual([t.history.open])
    await typeInto('revisions')
    expect(labels()).toEqual([t.history.open])
    await typeInto('Pin to')
    expect(labels()).toEqual([t.pins.pin])
    await typeInto('置顶')
    expect(labels()).toEqual([t.pins.pin])
    // Every word has to be found, not one of them.
    await typeInto('relocate trash')
    expect(labels()).toEqual([])
    // The two dictionaries do not drift: each action has words in both.
    for (const k of Object.keys(en.pageMenu.keywords) as (keyof typeof en.pageMenu.keywords)[]) {
      expect(en.pageMenu.keywords[k]).not.toBe('')
      expect(zhCN.pageMenu.keywords[k]).not.toBe('')
    }
  })

  it('says so when nothing matches, and the field still says nothing is active', async () => {
    await openEditorPage('正文')
    await open()
    await typeInto('zzzz')
    expect(options().length).toBe(0)
    expect(q('[data-slot="action-menu"] [role="status"]')!.textContent).toBe(t.pageMenu.empty)
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
    // Enter with nothing active does nothing, and the menu stays.
    await key('Enter')
    expect(dialog()).not.toBeNull()
    await typeInto('删')
    expect(q('[data-slot="action-menu"] [role="status"]')!.textContent).toBe(t.pageMenu.results(1))
  })

  it('makes the first match active while typing, and Enter runs it', async () => {
    await openEditorPage('正文')
    await open()
    await typeInto('delete')
    expect(activeText()).toBe(t.editor.delete)
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    await key('Enter')
    await closed()
    await settle(() => q('[role="alertdialog"]') !== null, 'the question about deleting')
  })

  it('chooses with plain Enter only: Shift with Enter is the field’s, and chooses nothing', async () => {
    await openEditorPage('正文')
    await open()
    await typeInto('delete')
    const e = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })
    await act(async () => void field().dispatchEvent(e))
    expect(e.defaultPrevented).toBe(false)
    expect(dialog()).not.toBeNull()
    expect(q('[role="alertdialog"]')).toBeNull()
    await key('Enter')
    await closed()
    await settle(() => q('[role="alertdialog"]') !== null, 'the question about deleting')
  })

  it('moves with the arrows, which wrap, and with Home and End', async () => {
    await openEditorPage('正文')
    await open()
    await key('ArrowDown')
    expect(activeText()).toBe(tsh.share)
    await key('ArrowDown')
    expect(activeText()).toBe(t.history.open)
    await key('ArrowUp')
    await key('ArrowUp')
    // Up from the first goes to the last.
    expect(activeText()).toBe(t.editor.delete)
    await key('ArrowDown')
    expect(activeText()).toBe(tsh.share)
    await key('End')
    expect(activeText()).toBe(t.editor.delete)
    await key('Home')
    expect(activeText()).toBe(tsh.share)
    // The first Up with nothing active goes to the last.
    await typeInto('x')
    await typeInto('')
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
    await key('ArrowUp')
    expect(activeText()).toBe(t.editor.delete)
    // Only one is active, and the field's pointer is the same as the option's mark.
    expect(options().filter((o) => o.getAttribute('aria-selected') === 'true').length).toBe(1)
  })

  it('leaves the keys with Shift, Ctrl, Meta or Alt to the field, so its text can be selected', async () => {
    await openEditorPage('正文')
    await open()
    await typeInto('移动')
    const before = activeText()
    for (const [k, mods] of [
      ['Home', { shiftKey: true }],
      ['End', { shiftKey: true }],
      ['ArrowUp', { shiftKey: true }],
      ['ArrowDown', { shiftKey: true }],
      ['Home', { ctrlKey: true }],
      ['End', { metaKey: true }],
      ['ArrowDown', { altKey: true }],
      ['Enter', { shiftKey: true }],
    ] as const) {
      const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods })
      await act(async () => void field().dispatchEvent(e))
      expect(e.defaultPrevented, `${k} with ${Object.keys(mods)[0]}`).toBe(false)
      expect(activeText()).toBe(before)
      expect(dialog()).not.toBeNull()
    }
    // Without a modifier the keys are the list's again.
    await key('End')
    expect(activeText()).toBe(labels().at(-1))
  })

  it('takes back the query on the first Escape, closes on the second, and gives the focus back', async () => {
    await openEditorPage('正文')
    await open()
    await typeInto('move')
    await key('Escape')
    expect(dialog()).not.toBeNull()
    expect(field().value).toBe('')
    expect(options().length).toBe(10)
    await key('Escape')
    await closed()
    await settle(() => document.activeElement === trigger(), 'the focus back on the button')
    // It opens again with nothing left of the last time.
    await open()
    expect(field().value).toBe('')
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
  })

  it('reports the page from "Report page…", named in the dialog', async () => {
    await openEditorPage('正文', 'viewer')
    await open()
    await click(options().find((o) => o.textContent === tmo.report.page)!)
    await settle(() => q('[data-slot="report-dialog"]') !== null, 'the dialog')
    expect(q('[data-slot="report-dialog"]')!.textContent).toContain(tmo.report.title.page)
  })

  it('runs an action that is clicked, and closes', async () => {
    await openEditorPage('正文')
    await open()
    await click(options().find((o) => o.textContent === t.editor.delete)!)
    await closed()
    await settle(() => q('[role="alertdialog"]') !== null, 'the question about deleting')
  })

  it('has no Tab stop among the options: Tab goes from the field to what is under the list, and out', async () => {
    await openEditorPage('正文')
    await open()
    expect(options().every((o) => !o.hasAttribute('tabindex'))).toBe(true)
    expect(all('[data-slot="action-menu-footer"] button').length).toBe(1)
  })

  it('tells the words and characters, when it was edited and the date in the header, with no request', async () => {
    await openEditorPage('你好世界 hello world\n\n```\ncode here\n```\n', 'editor', { created: '2026-11-21' })
    const fetched = vi.spyOn(globalThis, 'fetch')
    await open()
    // 4 + 2 + 2 words; the characters are all that are not white space.
    const foot = q('[data-slot="action-menu-footer"]')!
    expect(foot.querySelector('dl')).not.toBeNull()
    expect(foot.textContent).toContain(t.pageMenu.words(8))
    expect(foot.textContent).toContain(t.pageMenu.characters(4 + 10 + 8))
    expect(foot.textContent).toContain(t.pageMenu.created('2026-11-21'))
    const edited = foot.querySelector('button')!
    expect(edited.textContent).toMatch(new RegExp(`^${t.pageMenu.edited('.+')}$`))
    // The exact moment is the hover text.
    expect(edited.getAttribute('title')).toMatch(/\d/)
    await typeInto('move')
    expect(fetched).not.toHaveBeenCalled()
    fetched.mockRestore()
  })

  it('names who last edited the page and when, from the page it already has, with no request', async () => {
    await openEditorPage('正文', 'editor', {}, { name: '暮雪', agoMs: 3 * 3_600_000 })
    const fetched = vi.spyOn(globalThis, 'fetch')
    await open()
    const foot = q('[data-slot="action-menu-footer"]')!
    const line = foot.querySelector('button')!
    expect(line.textContent!.startsWith(`${t.pageMenu.editedBy('暮雪')} · `)).toBe(true)
    expect(line.textContent).not.toContain(t.pageMenu.edited(''))
    expect(line.getAttribute('title')).toMatch(/\d/)
    expect(fetched).not.toHaveBeenCalled()
    fetched.mockRestore()
  })

  it('says only when it was written when no commit of the page is known', async () => {
    await openEditorPage('正文')
    await open()
    const line = q('[data-slot="action-menu-footer"]')!.querySelector('button')!
    expect(line.textContent).toMatch(new RegExp(`^${t.pageMenu.edited('.+')}$`))
    expect(line.textContent).not.toContain(t.pageMenu.editedBy(''))
  })

  it('cuts a long name with an ellipsis and keeps the time and the line inside the menu', async () => {
    const long = '很长的名字'.repeat(30)
    await openEditorPage('正文', 'editor', {}, { name: long, agoMs: 60_000 })
    await open()
    const foot = q('[data-slot="action-menu-footer"]')!
    const line = foot.querySelector('button')!
    const [name, when] = Array.from(line.querySelectorAll('span'))
    expect(name.textContent).toBe(t.pageMenu.editedBy(long))
    // The line takes the row's width, so a short name is never cut (sized to its content it fell a few pixels short).
    expect(name.closest('dd')?.className).toContain('flex-1')
    expect(name.className).toContain('truncate')
    expect(name.className).toContain('min-w-0')
    expect(when.className).toContain('shrink-0') // the time is not what is cut
    expect(line.className).toContain('max-w-full')
    expect(line.parentElement!.className).toContain('min-w-0')
  })

  it('counts what was typed and is not yet saved, and not the title', async () => {
    await openEditorPage('一')
    await act(async () => {
      editorOf().commands.insertContentAt(editorOf().state.doc.content.size - 1, ' 二三')
    })
    await open()
    expect(q('[data-slot="action-menu-footer"]')!.textContent).toContain(t.pageMenu.words(3))
  })

  it('opens the history from the edited line', async () => {
    await openEditorPage('正文')
    await open()
    const foot = q('[data-slot="action-menu-footer"]')!
    await click(foot.querySelector('button')!)
    await closed()
    await settle(() => byLabel(t.history.list) !== null, 'the history of the page')
  })

  it('is as wide as the screen allows and no wider', async () => {
    await openEditorPage('正文')
    await open()
    const popup = q('[data-slot="popover-content"]')!
    // 20rem, and never wider than what the window leaves (ui/popover).
    expect(popup.classList).toContain('w-80')
    expect(popup.classList).toContain('max-w-(--available-width)')
    expect(options().every((o) => o.className.includes('pointer-coarse:min-h-11'))).toBe(true)
  })
})

describe('the page menu, when the bar is narrow', () => {
  beforeEach(() => void restore.push(screen()))

  it('holds what the bar folded away, in its place in the order', async () => {
    restore.push(barWidth([500, 500, 500, 500, 500], 100))
    await openEditorPage('正文')
    await open()
    expect(labels()).toEqual([
      tsh.share,
      t.history.open,
      t.pageLinks.backlinksOpen,
      ttd.page.action,
      t.editor.saveVersion,
      t.pins.pin,
      t.icons.menu,
      t.cover.add,
      widthRow,
      t.exporting.menu,
      t.editor.move,
      tmo.report.page,
      t.editor.delete,
    ])
    // There is nothing to save yet: the line is there and cannot be used.
    const save = options().find((o) => o.textContent === t.editor.saveVersion)!
    expect(save.getAttribute('aria-disabled')).toBe('true')
    await typeInto('保存')
    await key('Enter')
    expect(dialog()).not.toBeNull()
  })

  it('has only the extras when the bar has given up that much', async () => {
    restore.push(barWidth([500, 500, 100, 100, 100], 300))
    await openEditorPage('正文')
    await open()
    expect(labels()).toEqual([
      tsh.share,
      t.history.open,
      t.pageLinks.backlinksOpen,
      ttd.page.action,
      t.pins.pin,
      t.icons.menu,
      t.cover.add,
      widthRow,
      t.exporting.menu,
      t.editor.move,
      tmo.report.page,
      t.editor.delete,
    ])
  })

  it('says Share with "…" in the menu, and without on the button of the bar', async () => {
    await openEditorPage('正文')
    const button = q('[data-slot="share-button"]')!
    expect([button.textContent, button.title, button.getAttribute('aria-label')]).toEqual(['分享', '分享', '分享'])
    await open()
    expect(labels()).toContain('分享…')
  })

  it('has the reminder as a bell in the bar while the bar has room, and not in the menu', async () => {
    await openEditorPage('正文')
    expect(byLabel(onButton(ttd.page.action))).not.toBeNull()
    await open()
    expect(labels()).not.toContain(ttd.page.action)
  })

  it('opens the reminder picker from "Remind me…" once the bar has folded the bell away', async () => {
    restore.push(barWidth([500, 500, 100, 100, 100], 300))
    await openEditorPage('正文')
    await open()
    await click(options().find((o) => o.textContent === ttd.page.action)!)
    // The picker is a dialog too: the menu is gone when its search field is.
    await settle(() => field() === null, 'the menu closed')
    await settle(() => q('[data-slot="reminder-picker"]') !== null, 'the reminder picker')
    expect(q('[data-slot="popover-content"] [data-slot="reminder-picker"]')).not.toBeNull()
  })

  it('has no "Export…" where there is nothing to choose: no files, in a phone app that does not print', async () => {
    const shell = installFakeShell({ platform: 'android', calls: [] })
    try {
      await openEditorPage('正文', 'editor', {}, undefined, (s) => void (s.info.canExport = false))
      await open()
      expect(options().map((o) => o.textContent)).not.toContain(t.exporting.menu)
    } finally {
      shell.remove()
    }
  })

  it('has "Export…" for the files alone in a phone app that does not print, and does not find it by "print"', async () => {
    const shell = installFakeShell({ platform: 'android', calls: [] })
    try {
      await openEditorPage('正文')
      await open()
      expect(options().map((o) => o.textContent)).toContain(t.exporting.menu)
      for (const word of ['print', '打印', 'pdf']) {
        await type(field(), word)
        expect(options().map((o) => o.textContent)).not.toContain(t.exporting.menu)
      }
      await type(field(), 'markdown')
      expect(options().map((o) => o.textContent)).toContain(t.exporting.menu)
    } finally {
      shell.remove()
    }
  })

  it('has "Export…" for printing alone in a browser, where files may not be exported', async () => {
    await openEditorPage('正文', 'editor', {}, undefined, (s) => void (s.info.canExport = false))
    await open()
    expect(options().map((o) => o.textContent)).toContain(t.exporting.menu)
    await type(field(), 'print')
    expect(options().map((o) => o.textContent)).toContain(t.exporting.menu)
  })

  it('opens the export dialog from "Export…": Markdown, HTML and print are there to choose', async () => {
    await openEditorPage('正文')
    await open()
    await click(options().find((o) => o.textContent === t.exporting.menu)!)
    await settle(() => q('[data-slot="export-dialog"]') !== null, 'the export dialog')
    const choice = (label: string) => q<HTMLButtonElement>(`[data-slot="export-dialog"] [data-choice="${label}"]`)!
    expect(choice(t.exporting.markdown).disabled).toBe(false)
    expect(choice(t.exporting.html).disabled).toBe(false)
    expect(choice(t.exporting.print).disabled).toBe(false)
    // Print goes to the print view of this page, in the same tab.
    await click(choice(t.exporting.print))
    await settle(() => locationText().endsWith('/print'), 'the print view address')
    expect(q('[data-slot="export-dialog"]')).toBeNull()
  })
})

describe('the page menu for someone who cannot write', () => {
  beforeEach(() => void restore.push(screen()))

  it('has the history and nothing that changes the page', async () => {
    restore.push(barWidth([500, 500, 500, 500, 500], 100))
    await openEditorPage('正文', 'viewer')
    await open()
    expect(labels()).toEqual([
      tsh.share,
      t.history.open,
      t.pageLinks.backlinksOpen,
      ttd.page.action,
      t.exporting.menu,
      // Whoever can read a page of a shared space can report it.
      tmo.report.page,
    ])
  })
})

describe('the page menu on a phone', () => {
  beforeEach(() => void restore.push(screen({ phone: true, fine: false })))

  it('is a sheet from the bottom, with rows 44 px tall, and the field is not focused', async () => {
    await openEditorPage('正文')
    await click(trigger())
    await settle(() => field() !== null, 'the sheet')
    const sheet = q('[data-slot="sheet-content"]')!
    expect(sheet.getAttribute('data-side')).toBe('bottom')
    expect(sheet.getAttribute('role')).toBe('dialog')
    expect(sheet.contains(field())).toBe(true)
    expect(q('[data-slot="popover-content"]')).toBeNull()
    expect(options().length).toBeGreaterThan(0)
    expect(options().every((o) => o.className.split(' ').includes('min-h-11'))).toBe(true)
    // How tall it may be, and what it clears at the bottom, is every sheet's (edges.css).
    expect(sheet.getAttribute('data-layer')).toBe('sheet')
    expect(sheet.querySelector('button[aria-label="' + t.common.close + '"]')!.className).toContain('size-11')
    expect(field().className).toContain('h-11')
    expectCompactHit(q('[data-slot="action-menu-footer"] button'))
    // The panel has the focus, so nothing is typed into the field and no keyboard comes up.
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    expect(document.activeElement).not.toBe(field())
    expect(sheet.contains(document.activeElement)).toBe(true)
    // The arrows work from there too.
    await press(sheet, 'ArrowDown')
    expect(activeText()).toBe(t.pageMenu.goToFolder)
  })

  it('runs an action by a tap and closes', async () => {
    await openEditorPage('正文')
    await click(trigger())
    await settle(() => field() !== null, 'the sheet')
    await click(options().find((o) => o.textContent === t.editor.delete)!)
    await settle(() => q('[role="alertdialog"]') !== null, 'the question about deleting')
  })
})

describe('the page menu on a phone with the keyboard up', () => {
  const root = document.documentElement
  const scrollTo = vi.fn()
  beforeEach(() => {
    restore.push(screen({ phone: true, fine: false }))
    scrollTo.mockReset()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo
    const vv = {
      height: 400,
      width: 375,
      offsetTop: 0,
      get pageTop() {
        return window.scrollY + this.offsetTop
      },
      offsetLeft: 0,
      scale: 1,
      addEventListener() {},
      removeEventListener() {},
    }
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 800, configurable: true })
    restore.push(() => void Reflect.deleteProperty(window, 'visualViewport'))
  })
  const shell = () => q(`[${SHELL_ATTR}]`)

  it('takes the focus from the editor, so that the shell goes, and gives the page back as it was', async () => {
    await openEditorPage('甲\n\n乙\n')
    await act(async () => void editorOf().commands.focus('end'))
    await settle(() => shell() !== null, 'the shell')
    expect(root.hasAttribute(SHELL_ATTR)).toBe(true)
    scrollTo.mockClear()

    await click(trigger())
    await settle(() => field() !== null, 'the sheet')
    await settle(() => shell() === null, 'the shell off')
    expect(editorOf().isFocused).toBe(false)
    expect(root.hasAttribute(SHELL_ATTR)).toBe(false)
    expect(root.style.getPropertyValue('--vvh')).toBe('')
    // The shell put the document where the page was showing as it went; that is the only move there is.
    const movedWhenOff = scrollTo.mock.calls.length

    await click(q(`[data-slot="sheet-content"] button[aria-label="${t.common.close}"]`)!)
    await closed()
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    // Back on the page: the editor is not made to take the focus (that would bring the keyboard up again), the shell
    // does not come back by itself, and the page is not scrolled again.
    expect(shell()).toBeNull()
    expect(root.hasAttribute(SHELL_ATTR)).toBe(false)
    expect(document.activeElement).toBe(trigger())
    expect(scrollTo).toHaveBeenCalledTimes(movedWhenOff)
    expect(editorOf().state.doc.textContent).toBe('甲乙')
  })
})

describe('the page menu on a tablet with a touch screen', () => {
  beforeEach(() => void restore.push(screen({ phone: false, fine: false })))

  it('is a popover with rows 44 px tall to the finger, and the field is not focused', async () => {
    await openEditorPage('正文')
    await click(trigger())
    await settle(() => field() !== null, 'the popover')
    expect(q('[data-slot="popover-content"]')).not.toBeNull()
    expect(q('[data-slot="sheet-content"]')).toBeNull()
    expect(options().every((o) => o.className.includes('pointer-coarse:min-h-11'))).toBe(true)
    expect(field().className).toContain('pointer-coarse:h-11')
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    expect(document.activeElement).not.toBe(field())
  })
})

// A peek: the editor beside a listing, which has no backlinks and opens the full page through its panel.
function Listing() {
  const { space = '' } = useParams()
  const navigate = useNavigate()
  const frameRef = useRef<HTMLDivElement>(null)
  const id = useSearchParams()[0].get('peek')
  return id ? (
    <div ref={frameRef} tabIndex={-1}>
      <EditorHost
        space={space}
        id={id}
        frame={{
          kind: 'peek',
          frameRef,
          onClose: () => {},
          onExpand: (opts) => void navigate(`/s/${space}/p/${id}`, { state: opts ?? null }),
          onOpenPage: () => {},
        }}
      />
    </div>
  ) : null
}

describe('the page menu in a peek', () => {
  beforeEach(() => void restore.push(screen()))

  async function openPeek() {
    let space = ''
    let id = ''
    peeked = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        space = sharedSpace(fx.data, 'editor').info.id
        id = (
          fx.on(space)('POST', '/pages', { folder: 'Notes', meta: { title: '甲页' }, body: '甲的正文' }).body as {
            id: string
          }
        ).id
        return [`/s/${space}/list?peek=${id}`]
      },
      routes: [
        {
          path: '/s/:space/list',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <Listing />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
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
    await settle(() => q('.pb-prose') !== null, 'the editor in the peek')
    return { space, id }
  }

  it('starts with opening the page in full and in a tab, and has no backlinks even when the bar is narrow', async () => {
    restore.push(barWidth([500, 500, 500, 500, 500], 100))
    await openPeek()
    await open()
    expect(labels()).toEqual([
      t.peek.expand,
      t.manage.openNewTab,
      t.history.open,
      t.editor.saveVersion,
      t.pins.pin,
      t.icons.menu,
      t.cover.add,
      widthRow,
      t.exporting.menu,
      t.editor.move,
      tmo.report.page,
      t.editor.delete,
    ])
    // In either language.
    await typeInto('expand')
    expect(labels()).toEqual([t.peek.expand])
  })

  it('opens the full page through the panel, and a tab for itself', async () => {
    const { space, id } = await openPeek()
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    await open()
    await click(options().find((o) => o.textContent === t.manage.openNewTab)!)
    expect(opened).toHaveBeenCalledWith(`/s/${space}/p/${id}`, '_blank', 'noopener')
    await open()
    await click(options().find((o) => o.textContent === t.peek.expand)!)
    await settle(() => locationText() === `/s/${space}/p/${id}`, 'the full page')
    expect(locationState()).toBeNull()
  })

  it('counts the words of the page that is in the peek', async () => {
    await openPeek()
    await open()
    expect(q('[data-slot="action-menu-footer"]')!.textContent).toContain(t.pageMenu.words(4))
  })
})

describe('the icon dialog of a page with no title', () => {
  beforeEach(() => void restore.push(screen()))

  it('names the page by the placeholder, never by its id', async () => {
    await openEditorPage('正文', 'editor', { title: '' })
    const id = locationText().split('/p/')[1]
    await open()
    await click(options().find((o) => o.textContent === t.icons.menu)!)
    await settle(() => document.querySelector('[data-slot="icon-picker"]') !== null, 'the picker')
    const text = document.querySelector('[data-slot="dialog-content"]')!.textContent!
    expect(text).toContain(t.icons.forPage(t.editor.titlePlaceholder))
    expect(text).not.toContain(id)
  })
})
