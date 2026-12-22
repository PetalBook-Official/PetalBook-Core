import { createElement, useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { GoingMark } from '@/components/auth/GoingTo'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'

// Where the browser is on its way to: a provider's sign-in page, or an organization's single sign-on.
export interface Destination {
  name: string
  icon: string
  // An organization's own, found by its address.
  org?: boolean
}

// How long the page may stay as it was after a click on a provider before it says where it is going: a quick answer
// takes the page away first.
export const GOING_AFTER_MS = 400

// What the page's frame says while the browser is on its way (props of AuthLayout).
export const goingFrame = (to: Destination) => ({
  heading: ts.login.goingTo(to.name),
  intro: to.org ? ts.login.goingToSso : ts.login.goingToProvider(t.appName),
  mark: createElement(GoingMark, to),
  step: 'going',
  depth: 2,
})

export interface Going {
  // The link that was pressed, which shows that it was.
  pressed: string
  // Set once the page says where it is going.
  to: Destination | null
  // For the click of a link: the link does the going, and nothing here holds it back.
  follow: (e: MouseEvent, key: string, to: Destination) => void
  // For a page that goes by itself.
  go: (to: Destination) => void
  cancel: () => void
}

// `onReturn` is called when the person comes back to the page as it was left (the browser's Back button).
export function useGoing(onReturn?: () => void): Going {
  const [pressed, setPressed] = useState('')
  const [to, setTo] = useState<Destination | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stay = useCallback(() => {
    clearTimeout(timer.current)
    setPressed('')
    setTo(null)
  }, [])
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      stay()
      onReturn?.()
    }
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [stay, onReturn])
  useEffect(() => () => clearTimeout(timer.current), [])
  return {
    pressed,
    to,
    follow: (e, key, where) => {
      // A click that opens another tab or window leaves this page where it is.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return
      setPressed(key)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setTo(where), GOING_AFTER_MS)
    },
    go: setTo,
    cancel: () => {
      window.stop()
      stay()
    },
  }
}
