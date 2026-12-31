// @vitest-environment jsdom
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readdirSync, readFileSync } from 'node:fs'
import { compile } from 'tailwindcss'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installLastPointer } from './lastPointer'

const marked = () => document.documentElement.hasAttribute('data-hovers')

describe('the mark of a mouse on a touch screen', () => {
  // A touch screen as the media queries see it: with a mouse attached, or without.
  let mouse = true
  let changed = () => {}
  const real = window.matchMedia
  let remove = () => {}
  beforeEach(() => {
    mouse = true
    window.matchMedia = ((media: string) => ({
      media,
      get matches() {
        return media === '(hover: none) and (any-hover: hover)' && mouse
      },
      addEventListener: (_: string, f: () => void) => (changed = f),
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    remove = installLastPointer()
  })
  afterEach(() => {
    remove()
    window.matchMedia = real
  })
  const point = (type: string, pointerType: string, buttons = 0) =>
    document.body.dispatchEvent(new PointerEvent(type, { pointerType, buttons, bubbles: true }))

  it('comes with a move of the mouse and goes with a finger', () => {
    expect(marked()).toBe(false)
    point('pointermove', 'mouse')
    expect(marked()).toBe(true)
    point('pointerdown', 'touch')
    expect(marked()).toBe(false)
    // What the browser makes of a tap for old pages is not a mouse.
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
    expect(marked()).toBe(false)
    point('pointermove', 'mouse')
    expect(marked()).toBe(true)
  })

  it('comes with a pen that hovers, and not with one that only touches', () => {
    point('pointerdown', 'pen', 1)
    point('pointermove', 'pen', 1)
    expect(marked()).toBe(false)
    point('pointermove', 'pen')
    point('pointerdown', 'pen', 1)
    expect(marked()).toBe(true)
    // A pen that touches after the mouse, and has not hovered, leaves nothing hovered.
    point('pointermove', 'mouse')
    point('pointerdown', 'pen', 1)
    expect(marked()).toBe(false)
  })

  it('goes when the mouse is taken off, and comes again only with one', () => {
    point('pointermove', 'mouse')
    mouse = false
    changed()
    expect(marked()).toBe(false)
    point('pointermove', 'mouse')
    expect(marked()).toBe(false)
    mouse = true
    changed()
    point('pointermove', 'mouse')
    expect(marked()).toBe(true)
  })
})

// index.css as written: the bundler would hand back the compiled stylesheet.
const css: string = readFileSync('src/index.css', 'utf8')

describe('the hover variants', () => {
  const own = css.match(/@custom-variant hover \{[\s\S]*?\n\}/)?.[0] ?? ''
  const build = async (variant: string, candidates: string[]) =>
    (await compile(`${variant}\n@tailwind utilities;`)).build(candidates)
  const TOUCH = /@media \(hover: none\) and \(any-hover: hover\) \{[^{}]*\{[^{}]*\}\s*\}/g
  const candidates = [
    'hover:underline',
    'hover:enabled:underline',
    'enabled:hover:underline',
    'group-hover:underline',
    'group-hover/entry:underline',
    'peer-hover:underline',
    'peer-hover/box:underline',
    '[a]:hover:underline',
    '*:[a]:hover:underline',
  ]

  it.each(candidates)(
    '%s is what it was for a pointer that hovers, and follows the mark on a touch screen',
    async (c) => {
      const plain = await build('', [c])
      const ours = await build(own, [c])
      expect(plain).toContain('@media (hover: hover)')
      expect(ours).toContain('@media (hover: none) and (any-hover: hover)')
      expect(ours).toContain(':where([data-hovers] *)')
      const flat = (s: string) => s.replace(/\s+/g, '')
      expect(flat(ours.replace(TOUCH, ''))).toBe(flat(plain))
    },
  )

  it('are not turned round anywhere: that would make no style', async () => {
    expect(await build(own, ['not-hover:underline', 'not-group-hover:underline'])).not.toContain('underline')
    const files = (readdirSync('src', { recursive: true }) as string[]).filter(
      (f) => /\.(tsx?|css)$/.test(f) && !/\.test\.|index\.css$/.test(f),
    )
    expect(files.length).toBeGreaterThan(100)
    expect(files.filter((f) => /\bnot-(group-|peer-)?hover\b/.test(readFileSync(`src/${f}`, 'utf8')))).toEqual([])
  })

  it('keep their place among the variants', async () => {
    const order = async (variant: string) => {
      const out = await build(variant, ['hover:underline', 'focus:underline', 'active:underline', 'first:underline'])
      return [...out.matchAll(/^\.(\w+)\\:/gm)].map((m) => m[1])
    }
    expect(await order(own)).toEqual(await order(''))
  })
})
