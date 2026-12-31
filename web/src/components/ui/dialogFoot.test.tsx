// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Button } from './button'
import { AlertDialogFooter } from './alert-dialog'
import { DialogBody, DialogFooter } from './dialog'

// The foot of a dialog: no button is stretched, the actions stand at the right edge, a quiet one at the left with its
// words on the edge of the fields (index.css, dialog-foot).

const css: string = readFileSync('src/index.css', 'utf8')
const foot = /@utility dialog-foot \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

let ui: Root
beforeEach(() => {
  const sheet = document.head.appendChild(document.createElement('style'))
  sheet.textContent = `.dialog-foot {${foot}\n}`
  ui = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => ui.unmount())
  document.body.innerHTML = document.head.innerHTML = ''
})

describe('the foot of a dialog', () => {
  // Over a keyboard only part of these forms is in view.
  it.each(['NewSpaceDialog', 'NewLocalSpaceDialog'])('stays in view while the fields of %s scroll', (name) => {
    const source = sources[`/src/components/layout/${name}.tsx`]!
    expect(source).toMatch(
      /<DialogContent scroll className="flex flex-col overflow-hidden">\s*<form[^>]*className="flex min-h-0/,
    )
    expect(source).toMatch(/<\/DialogHeader>\s*<DialogBody>[\s\S]*<\/DialogBody>[\s\S]*<DialogFooter>/)
    // What went wrong stands above the buttons, not among the fields that may be scrolled away.
    expect(source).toMatch(/<\/DialogBody>[\s\S]*role="alert"[\s\S]*<DialogFooter>/)
    expect(source).toContain('useFaultInView(form, fieldError)')
  })

  it('has what scrolls over it fade, until its end is reached', async () => {
    await act(async () => ui.render(<DialogBody>Long</DialogBody>))
    const body = document.querySelector<HTMLElement>('[data-slot="dialog-body"]')!
    expect(body.className).toContain('var(--fade-bottom')
    const sized = (o: object) => Object.entries(o).forEach(([k, value]) => Object.defineProperty(body, k, { value }))
    sized({ scrollHeight: 700, clientHeight: 500 })
    body.dispatchEvent(new Event('scroll'))
    expect(body.style.getPropertyValue('--fade-bottom')).toBe('24px')
    body.scrollTop = 200
    body.dispatchEvent(new Event('scroll'))
    expect(body.style.getPropertyValue('--fade-bottom')).toBe('0px')
  })

  it('is one row that wraps at the right edge, in both kinds of dialog, with no part stretched', async () => {
    for (const Foot of [DialogFooter, AlertDialogFooter]) {
      await act(async () =>
        ui.render(
          <Foot>
            <Button>One</Button>
          </Foot>,
        ),
      )
      const el = document.querySelector('[data-slot$="dialog-footer"]')!
      expect(el.className).toMatch(/(^| )dialog-foot( |$)/)
      expect(el.className).not.toMatch(/flex-1|flex-col|grid/)
      expect(getComputedStyle(el).flexWrap).toBe('wrap')
      expect(getComputedStyle(el).justifyContent).toBe('flex-end')
    }
    expect(foot).toContain('flex: none')
    expect(foot).toContain('min-width: 4.5rem')
  })

  it('knows a quiet action by its variant, and puts it at the left on the edge of the fields', async () => {
    await act(async () =>
      ui.render(
        <DialogFooter>
          <Button variant="ghost">Remove</Button>
          <Button>Save</Button>
        </DialogFooter>,
      ),
    )
    const [quiet, main] = document.querySelectorAll('[data-slot="dialog-footer"] > button')
    expect(quiet!.matches('[data-variant="ghost"]:first-child:not(:last-child)')).toBe(true)
    expect(main!.matches('[data-variant="ghost"]')).toBe(false)
    expect(foot).toMatch(
      /> \[data-variant="ghost"\]:first-child:not\(:last-child\) \{\s*margin-right: auto;\s*margin-left: calc\(-0\.625rem - 1px\);/,
    )
  })

  it('has no caller that stretches a button in it, or makes one taller', () => {
    const own: string[] = []
    for (const [path, source] of Object.entries(sources))
      for (const [block] of source.matchAll(/<((?:Alert)?DialogFooter|SheetFooter)\b[\s\S]*?<\/\1>/g))
        if (/[\s"'`:](flex-1|w-full|flex-col(-reverse)?|h-1[0-2])[\s"'`]/.test(block)) own.push(path)
    expect(own).toEqual([])
    // Nor a foot of its own that shares its width out on a phone.
    const shared = Object.entries(sources).filter(([, s]) => /phone:\*:flex-1/.test(s))
    expect(shared.map(([path]) => path)).toEqual([])
  })
})
