// @vitest-environment jsdom
// @ts-expect-error node types are not part of the app's build
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { bootApp } from '@/testing/shellApp'
import { installDomShims, settle } from '@/testing/harness'
import { smallSquareFrom, squareFrom } from './topBarFold'
import { topBarFrame, topBarGroupItem, topBarPanelFrame } from './topBarStyles'

// The top bar and the sidebar's head on a touch screen, and the line the two share on every screen. jsdom has no layout:
// the classes that do it are read.

beforeAll(installDomShims)
let app: Awaited<ReturnType<typeof bootApp>> | null = null
const animated: { el: Element; from: Keyframe }[] = []
afterEach(async () => {
  await app?.stop()
  app = null
  animated.length = 0
  delete (Element.prototype as { animate?: unknown }).animate
})

const q = (s: string) => document.querySelector<HTMLElement>(s)
const toggle = () => q('button[data-slot="sidebar-trigger"]')!
const classes = (el: Element) => el.getAttribute('class')!.split(/\s+/)
const ready = () => settle(() => q('header[data-fold]') !== null && q('[data-slot="switcher"]') !== null, 'the page')
const isOpen = () => q('[data-slot="sidebar"][data-state="expanded"]') !== null
const setOpen = async (open: boolean) => {
  if (isOpen() !== open) await act(async () => toggle().click())
}

describe('the button of the sidebar on a touch screen', () => {
  it('is like the bell while the sidebar is shut, and in the color of the theme while it is open', async () => {
    app = await bootApp({})
    await ready()
    await setOpen(false)
    expect(toggle().closest('header[data-fold]')).not.toBeNull()
    expect(classes(toggle())).toEqual(
      expect.arrayContaining(['size-9', 'pointer-coarse:border-input', 'pointer-coarse:bg-background']),
    )
    await setOpen(true)
    expect(toggle().closest('[data-slot="sidebar-head"]')).not.toBeNull()
    expect(classes(toggle())).toEqual(
      expect.arrayContaining([
        'pointer-coarse:size-9',
        'pointer-coarse:[&&&&&]:bg-primary/14',
        'pointer-coarse:[&&&&&]:text-primary',
        'pointer-coarse:[&>svg]:size-5!',
      ]),
    )
    expect(classes(toggle())).not.toContain('pointer-coarse:border-input')
  })

  it('says whether the sidebar is open, and looks to a mouse as it does shut', async () => {
    app = await bootApp({})
    await ready()
    await setOpen(false)
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    const name = toggle().getAttribute('aria-label')
    await setOpen(true)
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(toggle().getAttribute('aria-label')).toBe(name)
    // What the plain button shows while something it opened is there is for menus.
    expect(classes(toggle())).toContain('aria-expanded:bg-transparent')
    expect(classes(toggle())).not.toContain('aria-expanded:bg-muted')
  })

  it('says on a phone whether the drawer is open', async () => {
    app = await bootApp({ phone: true, path: '/todos' })
    await settle(() => q('header[data-fold] button[data-slot="sidebar-trigger"]') !== null, 'the page')
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    const button = toggle()
    await act(async () => button.click())
    expect(button.getAttribute('aria-expanded')).toBe('true')
  })

  it('goes on from how and where the other one stood, for a finger alone', async () => {
    app = await bootApp({})
    await ready()
    await setOpen(false)
    const { exitGhostSwitch } = await import('@/components/ui/exitGhost')
    Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[]) {
      animated.push({ el: this, from: frames[0]! })
      return { cancel() {}, finish() {}, finished: Promise.resolve(), onfinish: null } as unknown as Animation
    }) as unknown as typeof Element.prototype.animate
    exitGhostSwitch.off = false
    let coarse = false
    const plain = window.matchMedia
    window.matchMedia = ((s: string) =>
      s === '(pointer: coarse)' ? { ...plain(s), matches: coarse } : plain(s)) as typeof window.matchMedia
    const ran = () => animated.filter((a) => a.el === toggle())
    try {
      await setOpen(true)
      expect(ran()).toHaveLength(0)
      coarse = true
      await setOpen(false)
      expect(ran()).toHaveLength(1)
      expect(Object.keys(ran()[0]!.from).sort()).toEqual([
        'backgroundColor',
        'borderColor',
        'boxShadow',
        'color',
        'translate',
      ])
      await setOpen(true)
      expect(ran()).toHaveLength(1)
    } finally {
      exitGhostSwitch.off = true
      window.matchMedia = plain
    }
  })
})

describe('the buttons of the bar on a touch screen', () => {
  const css: string = readFileSync('src/index.css', 'utf8')

  it('have icons of 20 px whoever draws them: the bar says it, not each button', () => {
    const rule = css.slice(css.indexOf('@utility bar-icons {')).split('\n}')[0]!
    expect(rule).toContain('@media (pointer: coarse)')
    expect(rule).toMatch(
      /:is\(button, a\)[^{]*> svg \{\s*width: min\(1\.25rem, 6\.5vw\) !important;\s*height: min\(1\.25rem, 6\.5vw\) !important;/,
    )
    for (const frame of [topBarFrame, topBarPanelFrame]) expect(frame.split(' ')).toContain('bar-icons')
  })

  it('leave no bar of their own without that rule', () => {
    const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    // A header as tall as the top bar that does not take the shared frame. The trail of the administration has no buttons
    // but the window's.
    const own = Object.entries(sources)
      .filter(([, text]) => /<header\b[^>]*h-\(--topbar-h\)/.test(text))
      .map(([file]) => file)
    expect(own).toEqual(['/src/components/admin/AdminLayout.tsx'])
  })

  it('are square once their words are folded away', () => {
    for (const step of [1, 4] as const)
      expect(squareFrom[step]).toBe(`fold-${step}:w-9 fold-${step}:px-0`)
    expect(smallSquareFrom[1]).toBe('fold-1:w-7 pointer-coarse:fold-1:w-9 fold-1:px-0')
    const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    // Every button whose words fold at the first step (`hideFrom[FOLD.words]`) takes the square of that step.
    const bad = Object.entries(sources)
      .filter(
        ([, text]) =>
          (text.match(/<span className=\{hideFrom\[FOLD\.words\]\}/g) ?? []).length >
          (text.match(/squareFrom\[FOLD\.words\]/gi) ?? []).length,
      )
      .map(([file]) => file)
    expect(bad).toEqual([])
  })

  it('show the chosen one of a group as a square of 30 px in a target of 44', () => {
    const on = topBarGroupItem(true).split(' ')
    expect(on).toEqual(
      expect.arrayContaining([
        'pointer-coarse:w-11',
        'touch-hit-y',
        'pointer-coarse:before:size-7.5',
        'pointer-coarse:before:m-auto',
        'pointer-coarse:before:bg-muted',
        'pointer-coarse:bg-transparent',
      ]),
    )
    expect(topBarGroupItem(false)).not.toContain('before:bg-muted')
    // It grows with the text, as the icon in it does: 30 px that stay are too small for an icon at 200%.
    expect(on).toContain('pointer-coarse:h-7.5')
  })
})

describe('the sidebar’s head and the top bar', () => {
  it('are as tall as each other in a browser too, below the safe area', async () => {
    app = await bootApp({})
    await ready()
    await setOpen(true)
    const head = q('[data-slot="sidebar-head"]')!
    // The line under the bar is part of its height: the head keeps as much free.
    expect(classes(head)).toEqual(expect.arrayContaining(['h-(--topbar-row)', 'pb-px', 'items-center']))
    expect(classes(q('[data-slot="sidebar-header"]')!)).toContain('pt-0')
    expect(q('[data-slot="sidebar-inner"]')!.className).toContain('pt-[calc(var(--app-top)-var(--viewas-h))]')
    expect(head.hasAttribute('data-titlebar-row')).toBe(false)
  })

  it('have names with one height of line, so that both stand on it alike', async () => {
    app = await bootApp({})
    await ready()
    await setOpen(true)
    expect(classes(q('[data-slot="switcher"] > span > span:last-child')!)).toContain('md:leading-5')
  })
})
