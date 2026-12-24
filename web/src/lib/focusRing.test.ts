// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { compile } from 'tailwindcss'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFocusRing } from './focusRing'

// The focus ring is the keyboard's: after a touch or a mouse press nothing draws one, also not where a script moved the
// focus (a list that closes gives it back to its button, and iOS takes that for the keyboard).

const root = document.documentElement
const pointed = () => root.hasAttribute('data-pointed')
let uninstall = () => {}
beforeEach(() => {
  uninstall = installFocusRing()
})
afterEach(() => {
  uninstall()
  document.body.innerHTML = ''
})

const put = (html: string) => {
  document.body.innerHTML = html
  return document.body.firstElementChild!
}
const press = (el: Element, pointerType: string) =>
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType, isPrimary: true }))
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }))

describe('the mark on the page', () => {
  it('is absent until something is pressed: the browser decides', () => {
    expect(pointed()).toBe(false)
  })

  it.each(['touch', 'mouse', 'pen'])('comes with a press by %s and goes with a key', (type) => {
    const button = put('<button></button>')
    press(button, type)
    expect(pointed()).toBe(true)
    key(button, 'Escape')
    expect(pointed()).toBe(false)
  })

  it('stays with a modifier, and with a shortcut that has one', () => {
    const button = put('<button></button>')
    press(button, 'mouse')
    for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) key(button, k)
    key(button, 'c', { ctrlKey: true })
    key(button, 'k', { metaKey: true })
    expect(pointed()).toBe(true)
  })

  it('stays while text is typed into a field that was pressed', () => {
    for (const html of ['<input>', '<textarea></textarea>', '<div contenteditable="true"></div>']) {
      const field = put(html)
      press(field, 'mouse')
      for (const k of ['a', ' ', 'Backspace', 'ArrowLeft', 'Home']) key(field, k)
      expect(pointed()).toBe(true)
      key(field, 'Tab')
      expect(pointed()).toBe(false)
    }
  })

  it("goes with the keys that move through a field's list, or leave the field", () => {
    const field = put('<input role="combobox">')
    for (const k of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape']) {
      press(field, 'mouse')
      key(field, k)
      expect(pointed()).toBe(false)
    }
  })

  it('stays with the return key of an on-screen keyboard', () => {
    const field = put('<input>')
    press(field, 'touch')
    key(field, 'Enter')
    expect(pointed()).toBe(true)
  })

  it('goes with every key on a control that is not typed into', () => {
    for (const html of ['<select></select>', '<input type="checkbox">', '<input type="radio">', '<a href="/">a</a>']) {
      const control = put(html)
      press(control, 'mouse')
      key(control, 'ArrowDown')
      expect(pointed()).toBe(false)
    }
  })
})

// The stylesheets as written: the bundler would hand back the compiled ones.
const read = (path: string): string => readFileSync(path, 'utf8')
const css = read('src/index.css')

describe('the styles of the focus', () => {
  const own = [/@custom-variant focus-visible [^\n]*/, /@custom-variant keys [^\n]*/]
    .map((r) => css.match(r)?.[0] ?? '')
    .join('\n')
  const build = async (candidate: string) => (await compile(`${own}\n@tailwind utilities;`)).build([candidate])
  const OUT = ':not(:where(html[data-pointed] *))'

  it.each([
    'focus-visible:underline',
    'focus-visible:enabled:underline',
    'group-focus-visible:underline',
    'group-focus-visible/swatch:underline',
    'peer-focus-visible:underline',
    'has-focus-visible:underline',
    'forced-colors:focus-visible:underline',
  ])('%s is drawn only for the keyboard', async (c) => {
    const built = await build(c)
    expect(built).toContain(':focus-visible')
    expect(built).toContain(OUT)
  })

  it('has a variant for the selectors that name the focus themselves', async () => {
    expect(await build('keys:has-[a:focus-visible]:underline')).toContain('html[data-pointed]')
  })

  const sources = import.meta.glob('/src/**/*.{ts,tsx,css}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>

  it('are not written anywhere without it', () => {
    const bare: string[] = []
    for (const path of Object.keys(sources)) {
      if (/\.test\.|\/testing\//.test(path)) continue
      if (path.endsWith('.css')) {
        // (The bundler gives a stylesheet as empty text.)
        const text = read(path.slice(1)).replace(/\/\*[\s\S]*?\*\//g, '')
        for (const [selector] of text.matchAll(/[^{};]*:focus-visible[^{};]*(?=\{)/g))
          if (!selector.includes('data-pointed') && !selector.includes(':not(:focus-visible)'))
            bare.push(`${path}: ${selector.trim()}`)
      } else
        for (const [word] of sources[path]!.matchAll(/[^\s'"`]*-\[[^\]\s]*:focus-visible\][^\s'"`]*/g))
          if (!word.startsWith('keys:')) bare.push(`${path}: ${word}`)
    }
    expect(bare).toEqual([])
  })

  // A field that is typed into says where the typing goes: it keeps the brand-colored border after a press, whatever
  // classes it has of its own. Said once, outside the layers, so that no utility outweighs it.
  it('leave a text field its border after a press', () => {
    const rule = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .match(/\n(html\[data-pointed\][^{}]*:focus[^{}]*)\{\s*border-color: var\(--ring\);/)
    expect(rule).not.toBeNull()
    const selector = rule![1]!.trim()
    const matches = (html: string) => {
      const field = put(html) as HTMLElement
      field.focus()
      press(field, 'mouse')
      return field.matches(selector)
    }
    for (const type of [
      '',
      'type="text"',
      'type="search"',
      'type="email"',
      'type="password"',
      'type="url"',
      'type="number"',
    ])
      expect(matches(`<input ${type}>`), type).toBe(true)
    expect(matches('<textarea></textarea>')).toBe(true)
    for (const type of [
      'date',
      'time',
      'datetime-local',
      'month',
      'week',
      'checkbox',
      'radio',
      'file',
      'range',
      'color',
    ])
      expect(matches(`<input type="${type}">`), type).toBe(false)
    expect(matches('<select></select>')).toBe(false)
    expect(matches('<button></button>')).toBe(false)
    // A field that says it is wrong keeps the color that says so.
    expect(matches('<input aria-invalid="true">')).toBe(false)
    expect(matches('<input class="border-destructive">')).toBe(false)
    // By the keyboard the field draws its own.
    const field = put('<input>') as HTMLElement
    field.focus()
    key(field, 'Tab')
    expect(field.matches(selector)).toBe(false)
  })

  it('are installed before the first render', () => {
    const main = read('src/main.tsx')
    expect(main.indexOf('installFocusRing()')).toBeGreaterThan(-1)
    expect(main.indexOf('installFocusRing()')).toBeLessThan(main.indexOf('createRoot(root)'))
  })
})
