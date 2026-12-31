// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { installDomShims, settle } from '@/testing/harness'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { HEIGHT } from '@/lib/rise'
import { EXIT_MS, exitGhostSwitch, makeGhost } from './exitGhost'

// A dialog that its owner unmounts the moment it is closed still plays its exit: a copy stays, in the closed state,
// until the animation is over.

beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
})
afterAll(() => void (exitGhostSwitch.off = true))

let m: { container: HTMLElement; root: Root } | undefined
afterEach(async () => {
  if (m) await act(async () => m!.root.unmount())
  m?.container.remove()
  m = undefined
})

function Owner() {
  const [shown, setShown] = useState(true)
  return shown ? (
    <Dialog open onOpenChange={(o) => !o && setShown(false)}>
      <DialogContent>
        <DialogTitle>Hello</DialogTitle>
        <input type="password" defaultValue="hunter2" aria-label="pw" />
        <input type="text" defaultValue="secret name" aria-label="name" />
        <textarea defaultValue="private text" aria-label="notes" />
      </DialogContent>
    </Dialog>
  ) : null
}

const ghosts = () => [...document.querySelectorAll<HTMLElement>('[data-exit-ghost]')]

describe('closing a dialog its owner unmounts', () => {
  it('leaves its popup and backdrop in the closed state until the exit is over, inert and out of the way', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () => root.render(<Owner />))
    expect(ghosts()).toHaveLength(0)
    await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
    // The real popup is gone; its copy plays the exit.
    const left = ghosts()
    expect(left.map((g) => g.dataset.slot).sort()).toEqual(['dialog-content', 'dialog-overlay'])
    for (const g of left) {
      expect(g.hasAttribute('data-open')).toBe(false)
      expect(g.hasAttribute('data-closed')).toBe(true)
      expect(g.hasAttribute('inert')).toBe(true)
      expect(g.style.pointerEvents).toBe('none')
    }
    expect(document.querySelectorAll('[role="dialog"]:not([data-exit-ghost])')).toHaveLength(0)
    await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 50))))
    expect(ghosts()).toHaveLength(0)
  })

  it('the copy keeps the words, has dots for a password, and is no dialog to the page', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () => root.render(<Owner />))
    const real = document.querySelector<HTMLInputElement>('input[aria-label="name"]')!
    real.value = 'typed after opening'
    await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
    const ghost = document.querySelector<HTMLElement>('[data-slot="dialog-content"][data-exit-ghost]')!
    expect(ghost).not.toBeNull()
    expect(ghost.querySelector('input[type="password"]')).toBeNull()
    expect([...ghost.querySelectorAll<HTMLInputElement>('input, textarea')].map((f) => f.value)).toEqual([
      '•••••••',
      'typed after opening',
      'private text',
    ])
    expect(document.body.innerHTML).not.toContain('hunter2')
    // What the page's shortcuts look for to know a dialog is open.
    expect(document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal]')).toBeNull()
    await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 50))))
  })

  it('leaves nothing where less motion is asked for', async () => {
    const media = window.matchMedia
    window.matchMedia = ((q: string) => ({ ...media(q), matches: q.includes('reduce') })) as typeof media
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () => root.render(<Owner />))
    await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
    window.matchMedia = media
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(ghosts()).toHaveLength(0)
  })

  it('a sheet on its way in turns round from where it is, and fades where less motion is asked for', async () => {
    for (const less of [false, true]) {
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      m = { container, root }
      await act(async () => root.render(<Owner />))
      const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
      popup.style.setProperty('--rises', '1')
      const real = window.getComputedStyle
      const look = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, p) => {
        if (el !== popup) return real(el, p)
        const now = {
          translate: '0px 40%',
          opacity: '1',
          getPropertyValue: (n: string) => (n === '--rises' ? '1' : ''),
        }
        return now as unknown as CSSStyleDeclaration
      })
      const put = vi.spyOn(document.body, 'appendChild')
      const from: string[] = []
      put.mockImplementation((node) => {
        from.push((node as unknown as HTMLElement).style.translate)
        return Node.prototype.appendChild.call(document.body, node) as never
      })
      const media = window.matchMedia
      if (less) window.matchMedia = ((q: string) => ({ ...media(q), matches: q.includes('reduce') })) as typeof media
      await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
      window.matchMedia = media
      look.mockRestore()
      put.mockRestore()
      expect(from).toContain('0px 40%')
      const [left] = ghosts().filter((g) => g.dataset.slot === 'dialog-content')
      expect(left!.style.translate).toBe('')
      expect(left!.hasAttribute('data-ending-style')).toBe(true)
      await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 100))))
      expect(ghosts()).toHaveLength(0)
      await act(async () => root.unmount())
      container.remove()
      m = undefined
    }
  })

  it('leaves nothing when the dialog is simply unmounted while closed, or never opened', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () =>
      root.render(
        <Dialog open={false}>
          <DialogContent>
            <DialogTitle>Hello</DialogTitle>
          </DialogContent>
        </Dialog>,
      ),
    )
    await act(async () => root.render(null))
    expect(ghosts()).toHaveLength(0)
  })
})

// The drawer of a phone, closed by the press that leaves its page: it starts to go, and the page it belongs to is taken
// away while it does.
describe('a sheet whose page goes while it is closing', () => {
  let set: (state: 'open' | 'closing' | 'gone') => void
  function Page() {
    const [state, setState] = useState<'open' | 'closing' | 'gone'>('open')
    useEffect(() => {
      set = setState
    }, [])
    return state === 'gone' ? null : (
      <Sheet open={state === 'open'}>
        <SheetContent side="left">
          <SheetTitle>Sections</SheetTitle>
          <nav data-testid="list" />
        </SheetContent>
      </Sheet>
    )
  }
  const show = async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () => root.render(<Page />))
  }
  // What runs in the element: jsdom has no transitions. While something does, the sheet stays in the page.
  const running = (on: boolean) => {
    const proto = Element.prototype as { getAnimations?: unknown }
    proto.getAnimations = () => (on ? [{ playState: 'running', finished: new Promise(() => {}) }] : [])
  }
  afterEach(() => void delete (Element.prototype as { getAnimations?: unknown }).getAnimations)

  it('goes on leaving, from where it was, with its list scrolled as it was', async () => {
    await show()
    running(true)
    await act(async () => set('closing'))
    const popup = document.querySelector<HTMLElement>('[data-slot="sheet-content"]')!
    expect(popup.hasAttribute('data-open')).toBe(false)
    popup.querySelector('nav')!.scrollTop = 40
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
    await act(async () => set('gone'))
    const left = ghosts()
    expect(left.map((g) => g.dataset.slot).sort()).toEqual(['sheet-content', 'sheet-overlay'])
    for (const g of left) {
      expect(g.hasAttribute('data-ending-style')).toBe(true)
      // As far into its exit as the sheet was.
      const into = -parseFloat(g.style.transitionDelay)
      expect(into).toBeGreaterThan(0)
      expect(into).toBeLessThan(EXIT_MS)
    }
    expect(left.find((g) => g.dataset.slot === 'sheet-content')!.querySelector('nav')!.scrollTop).toBe(40)
    await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 50))))
    expect(ghosts()).toHaveLength(0)
  })

  it('starts from open when nothing of its exit has been seen yet', async () => {
    await show()
    running(true)
    // The page goes before the next frame, however long it takes to make the next one.
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    await act(async () => set('closing'))
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
    await act(async () => set('gone'))
    frame.mockRestore()
    expect(ghosts()).toHaveLength(2)
    for (const g of ghosts()) expect(parseFloat(g.style.transitionDelay) || 0).toBe(0)
    await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 50))))
  })

  it('leaves nothing once its exit is over', async () => {
    await show()
    running(false)
    await act(async () => set('closing'))
    await settle(() => document.querySelector('[data-slot="sheet-content"]') === null, 'the end of the exit')
    await act(async () => set('gone'))
    expect(ghosts()).toHaveLength(0)
  })
})

// A copy is what the eye goes on following: nothing in it starts over, and nothing moves under it.
describe('the copy of a sheet', () => {
  interface Fake {
    animationName?: string
    id: string
    currentTime: number
    playState: string
    effect: {
      target: Element
      getKeyframes: () => Keyframe[]
      getTiming: () => EffectTiming
      getComputedTiming: () => { endTime: number; delay: number }
    }
    finish: () => void
  }
  const proto = Element.prototype as { getAnimations?: unknown; animate?: unknown }
  let running: Fake[] = []
  let played: { el: Element; frames: unknown; timing: unknown; currentTime: number }[] = []
  const fake = (target: Element, more: Partial<Fake> & { endTime?: number }): Fake => {
    const a: Fake = {
      id: '',
      currentTime: 0,
      playState: 'running',
      effect: {
        target,
        getKeyframes: () => [{ transform: 'translateY(100px)' }, { transform: 'translateY(0px)' }],
        getTiming: () => ({ duration: 320, easing: 'ease' }),
        getComputedTiming: () => ({ endTime: more.endTime ?? 150, delay: 0 }),
      },
      finish: () => void (a.playState = 'finished'),
      ...more,
    }
    return a
  }
  const root = document.documentElement
  let fresh: Fake[] = []
  const open = async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    m = { container, root: createRoot(container) }
    await act(async () => m!.root.render(<Owner />))
    const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
    popup.style.setProperty('--rises', '1')
    Object.defineProperty(popup, 'offsetHeight', { value: 589 })
    return popup
  }
  const close = async () => {
    await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
    return document.querySelector<HTMLElement>('[data-slot="dialog-content"][data-exit-ghost]')!
  }
  beforeAll(() => {
    // A copy has the animations of its content from the start again, as a browser does it.
    proto.getAnimations = function (this: Element) {
      if (!this.hasAttribute('data-exit-ghost')) return running.filter((a) => this.contains(a.effect.target))
      fresh = [...this.querySelectorAll('textarea, [data-slot="dialog-title"]')].map((el) =>
        fake(el, { animationName: 'pb-fade' }),
      )
      return fresh
    }
    proto.animate = function (this: Element, frames: unknown, timing: unknown) {
      const a = { el: this, frames, timing, currentTime: 0, id: '', cancel() {} }
      played.push(a)
      return a
    }
  })
  afterEach(async () => {
    running = []
    played = []
    root.removeAttribute('data-keyboard')
    root.removeAttribute('style')
    await new Promise((r) => setTimeout(r, EXIT_MS + 100))
  })
  afterAll(() => {
    delete proto.getAnimations
    delete proto.animate
  })

  it('stands where the sheet stood when the keyboard goes as it closes', async () => {
    root.setAttribute('data-keyboard', '')
    root.style.setProperty('--keyboard', '336px')
    root.style.setProperty('--window-under', '336px')
    await open()
    const copy = await close()
    root.removeAttribute('data-keyboard')
    root.style.setProperty('--keyboard', '0px')
    root.style.setProperty('--window-under', '34px')
    const kept = getComputedStyle(copy)
    expect(kept.getPropertyValue('--keyboard')).toBe('336px')
    expect(kept.getPropertyValue('--window-under')).toBe('336px')
    expect(copy.style.height).toBe('589px')
    expect(copy.hasAttribute('data-over-keyboard')).toBe(true)
  })

  it('shows what is in it as it was: what had faded in stays, and what was on its way goes on', async () => {
    const popup = await open()
    running = [fake(popup.querySelector('textarea')!, { animationName: 'pb-fade', currentTime: 60 })]
    await close()
    const [title, text] = ['H2', 'TEXTAREA'].map((tag) => fresh.find((a) => a.effect.target.tagName === tag)!)
    expect(title!.playState).toBe('finished')
    expect(text).toMatchObject({ playState: 'running', currentTime: 60 })
  })

  it('goes on with the motion of the height it was in, and its filled ground', async () => {
    const popup = await open()
    popup.style.boxShadow = '0 100px 0 0 red'
    running = [fake(popup, { id: HEIGHT, currentTime: 80 })]
    const copy = await close()
    const mine = played.filter((a) => a.el === copy)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ timing: { duration: 320 }, currentTime: 80 })
    expect(copy.style.boxShadow).toContain('100px')
  })
})

describe('a copy', () => {
  const page = (html: string) => {
    const el = document.createElement('div')
    el.innerHTML = html
    return el
  }
  const fields = (el: Element) => [...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')]
  const typed = (from: HTMLElement, ...words: string[]) => fields(from).forEach((f, i) => (f.value = words[i]!))

  it('keeps the choice of a list, and the words of an ordinary field', () => {
    const from = page(
      '<select><option>25</option><option>50</option></select><input type="search" /><input /><textarea>old</textarea>',
    )
    from.querySelector('select')!.selectedIndex = 1
    typed(from, 'ad', 'a name', 'two\nlines')
    const ghost = makeGhost(from)
    expect(ghost.querySelector('select')!.value).toBe('50')
    expect(fields(ghost).map((f) => f.value)).toEqual(['ad', 'a name', 'two\nlines'])
  })

  it('has dots for a hidden secret, and nothing of its value', () => {
    const from = page('<input type="password" value="hunter2" /><input type="password" />')
    typed(from, 'hunter2', '')
    const ghost = makeGhost(from)
    expect(fields(ghost).map((f) => [f.type, f.value])).toEqual([
      ['text', '•••••••'],
      ['text', ''],
    ])
    expect(ghost.innerHTML).not.toContain('hunter2')
  })

  it.each([
    ['a one-time code', '<input autocomplete="one-time-code" />'],
    ['a password that is shown', '<input type="text" autocomplete="current-password" />'],
    ['a new one', '<input autocomplete="section-a new-password" value="s3cret" />'],
    ['a marked field', '<input data-secret value="s3cret" />'],
    ['a marked key', '<textarea data-secret>s3cret</textarea>'],
  ])('is empty for %s', (_, html) => {
    const from = page(html)
    typed(from, 's3cret')
    const ghost = makeGhost(from)
    expect(fields(ghost)[0]!.value).toBe('')
    expect(ghost.innerHTML).not.toContain('s3cret')
  })

  it('still takes a field for a secret after it stopped being a password one', async () => {
    const from = document.body.appendChild(page('<input type="password" />'))
    fields(from)[0]!.setAttribute('type', 'text')
    await Promise.resolve()
    typed(from, 's3cret')
    expect(fields(makeGhost(from))[0]!.value).toBe('')
    from.remove()
  })
})
