import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'

// Motion in the unit tests: `animate` is recorded and nothing waits for real time. Everything has a place in one line,
// after what stands before it and as wide as its words, unless `place` says another.

export interface Played {
  el: HTMLElement
  frames: Keyframe[]
  ms: number
  end: () => void
}

export function recordMotion(place: (el: Element) => Partial<DOMRect> | undefined = () => undefined) {
  const seen = { played: [] as Played[], less: false }
  const width = (el: Element) => 20 + 8 * (el.textContent?.length ?? 0)
  const left = (el: Element): number => {
    const given = place(el)?.left
    if (given !== undefined) return given
    let x = el.parentElement ? left(el.parentElement) : 0
    for (let p = el.previousElementSibling; p; p = p.previousElementSibling) x += width(p)
    return x
  }
  beforeAll(() => {
    exitGhostSwitch.off = false
    Object.assign(Element.prototype, {
      animate(this: HTMLElement, frames: Keyframe[], { duration }: { duration: number }) {
        let over = () => {}
        const finished = new Promise<void>((done) => (over = done))
        const a = {
          id: '',
          currentTime: 0,
          playState: 'running',
          onfinish: null as (() => void) | null,
          effect: { getComputedTiming: () => ({ progress: 0 }) },
          finished,
          cancel: () => over(),
          finish: () => over(),
        }
        seen.played.push({ el: this, frames, ms: duration, end: () => (over(), a.onfinish?.()) })
        return a
      },
    })
  })
  afterAll(() => {
    exitGhostSwitch.off = true
    delete (Element.prototype as { animate?: unknown }).animate
  })
  afterEach(() => {
    seen.played = []
    seen.less = false
  })
  /** For each test, after the shims. */
  const start = () => {
    const media = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((q) =>
      q.includes('reduced-motion') ? ({ matches: seen.less, media: q } as MediaQueryList) : media(q),
    )
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [x, w] = [left(this), width(this)]
      const box = { left: x, x, top: 0, y: 0, width: w, height: 20, right: x + w, bottom: 20, ...place(this) }
      return box as DOMRect
    })
  }
  return {
    start,
    clear: () => void (seen.played = []),
    less: () => void (seen.less = true),
    all: () => seen.played,
    // What went to another place, by its words.
    moved: () => seen.played.filter((p) => /^translate/.test(String(p.frames[0]?.transform))),
    faded: () => seen.played.filter((p) => p.frames[0]?.opacity !== undefined),
    copies: () => [...document.querySelectorAll<HTMLElement>('[data-motion-ghost], [data-exit-ghost]')],
    end: () => seen.played.forEach((p) => p.end()),
  }
}
