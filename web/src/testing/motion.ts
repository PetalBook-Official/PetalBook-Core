import { afterEach, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'

// Motion in the unit tests, where it is switched off: from `start` to the end of the test `animate` is recorded, and
// nothing waits for real time.

export interface Played {
  el: HTMLElement
  frames: Keyframe[]
  ms: number
  end: () => void
}

// jsdom lays nothing out. What `start` is given says where an element is, and these are two ways to.
type Place = (el: Element) => Partial<DOMRect> | undefined

/** Everything in one line, after what stands before it and as wide as its words, unless `place` says another. */
export function inLine(place: Place = () => undefined): Place {
  const width = (el: Element) => 20 + 8 * (el.textContent?.length ?? 0)
  const left = (el: Element): number => {
    const given = place(el)?.left
    if (given !== undefined) return given
    let x = el.parentElement ? left(el.parentElement) : 0
    for (let p = el.previousElementSibling; p; p = p.previousElementSibling) x += width(p)
    return x
  }
  return (el) => {
    const [x, w] = [left(el), width(el)]
    return { left: x, x, width: w, height: 20, right: x + w, bottom: 20, ...place(el) }
  }
}

/** An element is as high as it has elements in it, so that a change of content is a change of height. */
export const asHighAsFull: Place = (el) => {
  const height = 10 * (el.querySelectorAll('*').length + 1)
  return { width: 300, height, right: 300, bottom: height }
}

export function recordMotion() {
  let played: Played[] = []
  let less = false
  let undo: (() => void)[] = []
  const stop = () => {
    undo.forEach((back) => back())
    undo = []
    played = []
    less = false
  }
  // (After what the test file itself does at the end of a test: what it takes off the page still has its motion.)
  afterEach(stop)
  const start = (place?: Place) => {
    stop()
    const { animate } = Element.prototype
    exitGhostSwitch.off = false
    undo.push(() => {
      exitGhostSwitch.off = true
      if (animate) Element.prototype.animate = animate
      else delete (Element.prototype as { animate?: unknown }).animate
    })
    Object.assign(Element.prototype, {
      animate(this: HTMLElement, frames: Keyframe[], { duration }: { duration: number }) {
        let over = () => {}
        const finished = new Promise<void>((done) => (over = done))
        const a = {
          id: '',
          currentTime: 0,
          startTime: performance.now() as number | null,
          playState: 'running',
          ready: Promise.resolve(),
          pause: () => void ((a.playState = 'paused'), (a.startTime = null)),
          play: () => void ((a.playState = 'running'), (a.startTime = performance.now() - a.currentTime)),
          onfinish: null as (() => void) | null,
          effect: { getComputedTiming: () => ({ progress: 0 }) },
          finished,
          cancel: () => over(),
          finish: () => over(),
        }
        played.push({ el: this, frames, ms: duration, end: () => (over(), a.onfinish?.()) })
        return a
      },
    })
    const media = window.matchMedia
    const asked = vi
      .spyOn(window, 'matchMedia')
      .mockImplementation((q) =>
        q.includes('reduced-motion') ? ({ matches: less, media: q } as MediaQueryList) : media(q),
      )
    undo.push(() => asked.mockRestore())
    if (!place) return
    const boxes = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const none = { left: 0, x: 0, top: 0, y: 0, width: 0, height: 0, right: 0, bottom: 0 }
      return { ...none, ...place(this) } as DOMRect
    })
    undo.push(() => boxes.mockRestore())
  }
  const reveals = (to: '0fr' | '1fr') =>
    played.filter((p) => p.el.dataset.slot === 'reveal' && p.frames[1]?.gridTemplateRows === to)
  return {
    start,
    stop,
    clear: () => void (played = []),
    less: () => void (less = true),
    all: () => played,
    // What went to another place, by its words.
    moved: () => played.filter((p) => /^translate/.test(String(p.frames[0]?.transform))),
    faded: () => played.filter((p) => p.frames[0]?.opacity !== undefined),
    // The rooms that open and close.
    opening: () => reveals('1fr'),
    closing: () => reveals('0fr'),
    copies: () => [...document.querySelectorAll<HTMLElement>('[data-motion-ghost], [data-exit-ghost]')],
    end: () => played.forEach((p) => p.end()),
  }
}
