// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChipInput } from '@/components/editor/ChipInput'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/i18n'
import { installKeyboardAway } from './keyboardAway'
import { installWindowEdges } from './windowEdges'

const root = document.documentElement
const $ = <T extends HTMLElement = HTMLElement>(css: string) => document.querySelector<T>(css)!
let remove = () => {}
let clean = () => {}

function keyboard(up: boolean) {
  root.toggleAttribute('data-keyboard', up)
}
function touch(el: Element, type: string, x = 100, y = 300) {
  const e = new Event(type, { bubbles: true, cancelable: true })
  const at = { clientX: x, clientY: y, target: el }
  Object.assign(e, { touches: type === 'touchend' ? [] : [at], changedTouches: [at] })
  el.dispatchEvent(e)
  return e
}
// As a browser does it: a press that is not taken from it becomes a click.
function tap(el: Element) {
  const pointer = { bubbles: true, cancelable: true, pointerType: 'touch', button: 0, isPrimary: true }
  act(() => {
    el.dispatchEvent(new PointerEvent('pointerdown', pointer))
    touch(el, 'touchstart')
    el.dispatchEvent(new PointerEvent('pointerup', pointer))
    if (touch(el, 'touchend').defaultPrevented) return
    for (const type of ['mousedown', 'mouseup', 'click'])
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }))
  })
}
function drag(el: Element, dx: number, dy: number, scrolled?: EventTarget) {
  act(() => {
    touch(el, 'touchstart')
    touch(el, 'touchmove', 100 + dx / 2, 300 + dy / 2)
    touch(el, 'touchmove', 100 + dx, 300 + dy)
    scrolled?.dispatchEvent(new Event('scroll'))
    touch(el, 'touchend', 100 + dx, 300 + dy)
  })
}
async function show(ui: React.ReactNode) {
  const host = document.body.appendChild(document.createElement('div'))
  const app = createRoot(host)
  await act(async () => app.render(ui))
  clean = () => {
    act(() => app.unmount())
    host.remove()
  }
}

beforeEach(() => {
  remove = installKeyboardAway()
  keyboard(true)
})
afterEach(() => {
  clean()
  clean = () => {}
  remove()
  keyboard(false)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('a tap beside a field', () => {
  const pressed = vi.fn()
  beforeEach(() => {
    pressed.mockClear()
    document.body.innerHTML = `<main><p>Text</p><button>Save</button><input value="typed"><input id="b">
      <div id="row" style="cursor: pointer"><span>Row</span></div><ul role="listbox"><li role="option">One</li></ul></main>`
    document.body.firstElementChild!.addEventListener('click', pressed)
    $('input').focus()
  })

  it('puts the keyboard away, and does nothing else', () => {
    tap($('p'))
    expect(document.activeElement).toBe(document.body)
    expect(pressed).not.toHaveBeenCalled()
    expect($<HTMLInputElement>('input').value).toBe('typed')
    // The next one is an ordinary tap.
    keyboard(false)
    tap($('p'))
    expect(pressed).toHaveBeenCalledOnce()
  })
  it.each(['button', '#row span', 'li', '#b', 'input'])('leaves a tap on what is pressed alone: %s', (css) => {
    tap($(css))
    expect(pressed).toHaveBeenCalledOnce()
  })
  it('is an ordinary tap without a keyboard on the screen, and with no field', () => {
    keyboard(false)
    tap($('p'))
    expect(pressed).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe($('input'))
    keyboard(true)
    $('input').blur()
    tap($('p'))
    expect(pressed).toHaveBeenCalledTimes(2)
  })
  it('is not a hold, which selects', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    touch($('p'), 'touchstart')
    now.mockReturnValue(1700)
    expect(touch($('p'), 'touchend').defaultPrevented).toBe(false)
    expect(document.activeElement).toBe($('input'))
  })
  it('leaves the bars of the editor to the editor', () => {
    document.body.innerHTML = '<div contenteditable="true" tabindex="0"></div><p></p><div data-editor-bar><i></i></div>'
    $('[contenteditable]').focus()
    tap($('i'))
    expect(document.activeElement).toBe($('[contenteditable]'))
    tap($('p'))
    expect(document.activeElement).toBe(document.body)
  })
})

describe('a drag', () => {
  beforeEach(() => {
    document.body.innerHTML = '<main><p>Text</p><textarea></textarea></main>'
    $('textarea').focus()
  })
  it('of the page puts the keyboard away, up or down', () => {
    drag($('p'), 2, 40)
    expect(document.activeElement).toBe(document.body)
    $('textarea').focus()
    drag($('p'), 2, -40)
    expect(document.activeElement).toBe(document.body)
  })
  it('to the side does not', () => {
    drag($('p'), 40, 5)
    expect(document.activeElement).toBe($('textarea'))
  })
  it('that begins in the field counts when the page scrolls, not the field', () => {
    drag($('textarea'), 0, 40)
    drag($('textarea'), 0, 40, $('textarea'))
    expect(document.activeElement).toBe($('textarea'))
    drag($('textarea'), 0, 40, document)
    expect(document.activeElement).toBe(document.body)
  })
  it('keeps the keyboard in the text of a page, and in a field within it', () => {
    document.body.innerHTML = '<p></p><div contenteditable="true" tabindex="0"><textarea></textarea></div>'
    for (const css of ['[contenteditable]', 'textarea']) {
      $(css).focus()
      drag($('p'), 0, 40)
      expect(document.activeElement).toBe($(css))
    }
  })
})

it('a dialog stays open by the tap or the drag beside it that puts the keyboard away, and closes by the next', async () => {
  const asked = vi.fn()
  await show(
    <Dialog open onOpenChange={asked}>
      <DialogContent>
        <DialogTitle>Name</DialogTitle>
        <input id="name" />
      </DialogContent>
    </Dialog>,
  )
  const behind = $('[data-slot="dialog-overlay"]')
  $('#name').focus()
  tap(behind)
  expect(asked).not.toHaveBeenCalled()
  expect(document.activeElement).not.toBe($('#name'))
  $('#name').focus()
  drag(behind, 0, 40)
  expect(asked).not.toHaveBeenCalled()
  expect(document.activeElement).not.toBe($('#name'))
  keyboard(false)
  tap(behind)
  expect(asked).toHaveBeenCalled()
})

it('suggestions stay as they are scrolled, with what is typed, and can be chosen', async () => {
  function Tags() {
    const [values, setValues] = useState<string[]>([])
    return (
      <>
        <p id="out">{values.join()}</p>
        <ChipInput
          values={values}
          onChange={setValues}
          used={[{ value: 'alpha', pages: 1 }]}
          icon={null}
          placeholder="Tag"
          label="Tags"
          removeLabel={(v) => v}
        />
      </>
    )
  }
  await show(<Tags />)
  const field = $<HTMLInputElement>('input')
  act(() => {
    field.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'al')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  drag($('[role="option"]'), 0, -40)
  expect(document.activeElement).toBe($('[role="listbox"]'))
  expect(field.value).toBe('al')
  expect($('#out').textContent).toBe('')
  keyboard(false)
  tap($('[role="option"]'))
  expect($('#out').textContent).toBe('alpha')
  expect($('[role="listbox"]')).toBeNull()
})

it('a field of several lines has a button for it, there while the keyboard is up', async () => {
  const sent = vi.fn((e: React.FormEvent) => e.preventDefault())
  await show(
    <form onSubmit={sent}>
      <Textarea defaultValue="typed" />
    </form>,
  )
  const field = $<HTMLTextAreaElement>('textarea')
  await act(async () => {
    field.focus()
    await new Promise((r) => setTimeout(r))
  })
  expect(root.hasAttribute('data-typing')).toBe(true)
  tap($(`button[aria-label="${t.keyboardBar.done}"]`))
  await new Promise((r) => setTimeout(r))
  expect(document.activeElement).toBe(document.body)
  expect(root.hasAttribute('data-typing')).toBe(false)
  expect(field.value).toBe('typed')
  expect(sent).not.toHaveBeenCalled()
})

describe('the height of the window', () => {
  const view = Object.assign(new EventTarget(), { width: 1280, height: 900, offsetTop: 0, scale: 1 })
  let removeEdges = () => {}
  // What a browser says of a window this high, of which a keyboard on the screen covers a part.
  function size(height: number, covered = 0) {
    vi.stubGlobal('innerHeight', height)
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: height })
    view.height = height - covered
    window.dispatchEvent(new Event('resize'))
    view.dispatchEvent(new Event('resize'))
  }
  beforeEach(async () => {
    remove()
    keyboard(false)
    vi.stubGlobal('visualViewport', view)
    removeEdges = installWindowEdges()
    remove = installKeyboardAway()
    size(900)
    await show(
      <>
        <p>Text</p>
        <Textarea defaultValue="typed" />
      </>,
    )
    await act(async () => $('textarea').focus())
    await new Promise((r) => setTimeout(r))
  })
  afterEach(() => {
    removeEdges()
    Reflect.deleteProperty(root, 'clientHeight')
    vi.unstubAllGlobals()
  })

  it('is not a keyboard when the window is made lower: no button, and a tap is an ordinary one', async () => {
    size(760)
    // Clicked in once more.
    act(() => $('textarea').blur())
    act(() => $('textarea').focus())
    await new Promise((r) => setTimeout(r))
    expect(root.hasAttribute('data-typing')).toBe(false)
    const pressed = vi.fn()
    $('p').addEventListener('click', pressed)
    tap($('p'))
    expect(pressed).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe($('textarea'))
  })
  it('tells of a keyboard that covers a part of it, in a window made lower too', async () => {
    size(760)
    size(760, 320)
    await new Promise((r) => setTimeout(r))
    expect(root.hasAttribute('data-typing')).toBe(true)
    tap($('p'))
    expect(document.activeElement).toBe(document.body)
    size(760)
    await new Promise((r) => setTimeout(r))
    expect(root.hasAttribute('data-typing')).toBe(false)
  })
})
