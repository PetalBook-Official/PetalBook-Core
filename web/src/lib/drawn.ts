// What is new on the screen is laid out and drawn for the first time in the frame its motion would begin in. That takes a
// phone so long that a good part of the way was over when the next frame came. So a motion of something large begins once
// frames follow each other.

// Longer than this between two frames is a stop, and nothing waits longer than that for the phone.
const FRAME_MOST = 40
const WAIT_MOST = 200

/** Calls `then` once the page was drawn as it is now. Returns how to call that off. */
export function whenDrawn(then: () => void): () => void {
  const began = performance.now()
  let last = began
  let frames = 0
  let waiting = 0
  const look = () => {
    const now = performance.now()
    const good = ++frames > 1 && now - last < FRAME_MOST
    last = now
    if (!good && now - began < WAIT_MOST) waiting = requestAnimationFrame(look)
    else then()
  }
  waiting = requestAnimationFrame(look)
  return () => cancelAnimationFrame(waiting)
}

/** Holds the motion an element comes in with (a class of its own, in CSS) at its first frame until it was drawn. */
export function beginsDrawn(el: HTMLElement): () => void {
  el.style.animationPlayState = 'paused'
  const go = () => el.style.removeProperty('animation-play-state')
  const off = whenDrawn(go)
  return () => {
    off()
    go()
  }
}
