import { afterEach, describe, expect, it, vi } from 'vitest'
import { SIDE } from '@/lib/motion'
import { refold, standing, widthBeside } from './topBarRefold'

// The buttons of the top bar while the sidebar opens or closes: from where they stood to where they stand, in its time.

const at = (el: Element, left: number, width: number) =>
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, width, 44))
const started: { el: Element; frames: Keyframe[]; how: KeyframeAnimationOptions }[] = []
const { animate } = Element.prototype

afterEach(() => {
  Element.prototype.animate = animate
  started.length = 0
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('the buttons of the bar beside the sidebar', () => {
  it('stay with the end of their ground, which goes from one width to the other', () => {
    Element.prototype.animate = function (this: Element, frames: Keyframe[], how: KeyframeAnimationOptions) {
      started.push({ el: this, frames, how })
      return {} as Animation
    } as typeof animate
    document.body.innerHTML =
      '<div id="bar"><div data-slot="bar-group"><b id="star"></b><b id="bell"></b><b id="share"></b></div></div>'
    const [bar, group, star, bell, share] = ['#bar', '#bar > div', '#star', '#bell', '#share'].map((s) =>
      document.querySelector<HTMLElement>(s)!,
    )
    at(bar!, 300, 140)
    at(group!, 300, 140)
    at(star!, 304, 44)
    at(bell!, 0, 0)
    at(share!, 392, 44)
    const before = standing(bar!)
    // The bar is wider: the bell is there again, and the star stands further from the end.
    at(group!, 256, 184)
    at(star!, 260, 44)
    at(bell!, 304, 44)
    refold(bar!, before)
    const of = (el: Element) => started.find((x) => x.el === el)
    expect(of(group!)!.frames.map((f) => f.width)).toEqual(['140px', '184px'])
    expect(of(star!)!.frames[0]).toEqual({ translate: '44px 0' })
    expect(of(bell!)!.frames[0]).toEqual({ opacity: 0 })
    expect(of(share!)).toBeUndefined()
    for (const { how } of started) expect(how).toMatchObject({ duration: SIDE.ms, easing: SIDE.ease })
  })

  it('are fitted for the width the bar will have', () => {
    document.body.innerHTML =
      '<div data-slot="sidebar-gap"></div><div data-slot="sidebar-container"></div><header></header>'
    const [gap, side, bar] = [...document.body.children] as HTMLElement[]
    at(side!, 0, 256)
    at(gap!, 0, 0)
    at(bar!, 0, 834)
    expect(widthBeside(bar!, true)).toBe(578)
    at(gap!, 0, 256)
    at(bar!, 256, 578)
    expect(widthBeside(bar!, false)).toBe(834)
  })
})
