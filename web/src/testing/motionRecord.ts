import { exitGhostSwitch } from '@/components/ui/exitGhost'

// The motion that is switched off in the tests, switched on with an `animate` that only takes note.
export interface Played {
  el: HTMLElement
  frames: Keyframe[]
}

export function recordMotion() {
  const played: Played[] = []
  const was = Element.prototype.animate
  exitGhostSwitch.off = false
  Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
    played.push({ el: this, frames: frames as Keyframe[] })
    return {
      id: '',
      onfinish: null,
      effect: { getComputedTiming: () => ({ progress: 0.5 }) },
      finished: new Promise(() => {}),
      cancel() {},
      finish() {},
    } as unknown as Animation
  }
  const reveals = (to: '0fr' | '1fr') =>
    played.filter((p) => p.el.dataset.slot === 'reveal' && p.frames[1]?.gridTemplateRows === to)
  return {
    played,
    opening: () => reveals('1fr'),
    closing: () => reveals('0fr'),
    stop() {
      exitGhostSwitch.off = true
      Element.prototype.animate = was
    },
  }
}

// jsdom lays nothing out: an element is as high as it has elements in it, so that a change of content is a change of
// height.
export function layOut() {
  const was = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const height = 10 * (this.querySelectorAll('*').length + 1)
    return { left: 0, top: 0, width: 300, height, right: 300, bottom: height, x: 0, y: 0 } as DOMRect
  }
  return () => void (Element.prototype.getBoundingClientRect = was)
}
