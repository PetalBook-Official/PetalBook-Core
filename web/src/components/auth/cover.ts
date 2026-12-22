import { useEffect } from 'react'
import { makeGhost, showSpinner, spinnerShown } from '@/components/ui/exitGhost'
import { flow, motionOk, MS } from '@/lib/motion'

// From the sign-in to the app: a copy of the page that was left lies over the app while it is put in place, takes no
// tap, and fades away. The app is under it from the first frame and can be used at once. The next page may be another
// one of the same kind (new terms, a password to choose), whose card goes on from this one's instead: it drops the copy.

// The longest it stays in full, however long the app takes.
const HOLD_MS = 500
let holds = 0
let asked = false
let cover: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null

export function raiseCover(screen: HTMLElement | null) {
  dropCover()
  asked = false
  if (!screen?.isConnected || !motionOk()) return
  const at = screen.getBoundingClientRect()
  const wait = spinnerShown(screen)
  const el = makeGhost(screen)
  el.dataset.motionGhost = ''
  Object.assign(el.style, {
    position: 'fixed',
    zIndex: '60',
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  })
  showSpinner(el, wait)
  // The dots of a password stay, over letters that mean nothing: the field would seem to be cleared as it is accepted.
  const typed = screen.querySelectorAll('input')
  el.querySelectorAll('input').forEach((copy, i) => {
    if (typed[i]?.type !== 'password') return
    copy.style.setProperty('-webkit-text-security', 'disc')
    copy.value = 'x'.repeat(typed[i].value.length)
  })
  document.body.append(el)
  cover = { el, timer: setTimeout(fade, HOLD_MS) }
}

// What shows under it is not the app yet: it stays while this is on, within its longest time.
export function useHoldCover(on: boolean) {
  useEffect(() => {
    if (!on) return
    holds++
    return () => {
      holds--
      if (holds === 0 && asked) fade()
    }
  }, [on])
}

export function dropCover() {
  if (!cover) return
  clearTimeout(cover.timer)
  cover.el.remove()
  cover = null
}

// The app is there.
export function liftCover() {
  asked = true
  if (holds === 0) fade()
}

function fade() {
  asked = false
  if (!cover) return
  const { el, timer } = cover
  clearTimeout(timer)
  cover = null
  el.style.opacity = '0'
  flow(el, [{ opacity: 1 }, { opacity: 0 }], { ms: MS.base, ease: 'ease-out' }).onfinish = () => el.remove()
}
