import { createElement, useCallback, useContext, useEffect, useRef, useState, type MouseEvent } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { applyAppSignIn } from '@/api/hooks'
import { GoingMark } from '@/components/auth/GoingTo'
import { signInFailure } from '@/components/auth/signInFailure'
import { externalSignIn, signsInByShell, type ProviderSignIn } from '@/lib/shell'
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
// In an app, how long the page says where it goes before the system's sheet comes over it: a name can be read in it.
export const SHEET_AFTER_MS = 1200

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
  // For the click of a link: the link does the going, and nothing here holds it back. In an app the system's sheet does.
  follow: (e: MouseEvent, key: string, to: Destination, way: ProviderSignIn) => void
  // For a page that goes by itself, to `href`.
  go: (to: Destination, way: ProviderSignIn, href: string) => void
  cancel: () => void
}

// The one place that starts a provider's sign-in from a page before the app. `onReturn` is called when the person comes
// back to the page as it was left (the browser's Back button; in an app, the sheet closed), `onFailed` with why it did
// not work in an app: a browser comes back to an address that says so.
export function useGoing(
  onReturn?: () => void,
  onFailed?: (message: string) => void,
  // For a page that does not leave by itself once there is a session.
  onSignedIn?: () => void,
): Going {
  const qc = useContext(QueryClientContext)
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
  // Which start is the one under way: what an earlier one ends with moves nothing.
  const turn = useRef(0)
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      turn.current++
    },
    [],
  )
  const inSheet = (to: Destination, way: ProviderSignIn) => {
    const mine = ++turn.current
    clearTimeout(timer.current)
    setTo(to)
    timer.current = setTimeout(() => void open(), SHEET_AFTER_MS)
    const open = async () => {
      const answer = await externalSignIn(way)
      let message = answer.result === 'failed' ? signInFailure(answer.code) : ''
      if (answer.result === 'signedIn')
        try {
          // Also after Cancel here: who completed the sheet is signed in.
          const session = await api.session(undefined, { tenant: null })
          if (session.user && qc) {
            applyAppSignIn(qc, session)
            return onSignedIn?.()
          }
          message = signInFailure('')
        } catch (e) {
          message = e instanceof ApiError ? e.message : signInFailure('')
        }
      if (mine !== turn.current) return
      stay()
      onReturn?.()
      if (message) onFailed?.(message)
    }
  }
  return {
    pressed,
    to,
    follow: (e, key, where, way) => {
      if (signsInByShell()) {
        e.preventDefault()
        if (e.button !== 0) return
        setPressed(key)
        return inSheet(where, way)
      }
      // A click that opens another tab or window leaves this page where it is.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return
      setPressed(key)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setTo(where), GOING_AFTER_MS)
    },
    go: (where, way, href) => {
      if (signsInByShell()) return inSheet(where, way)
      setTo(where)
      window.location.assign(href)
    },
    cancel: () => {
      turn.current++
      if (!signsInByShell()) window.stop()
      stay()
    },
  }
}
