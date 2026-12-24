import { useContext, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { UNSAFE_DataRouterContext, useBlocker, type Location } from 'react-router'
import { useQuestion, type Question } from '@/components/ui/question'
import { useAsksToLeave } from '@/lib/layers'
import { isAsking, onMayLeave } from '@/lib/leaving'

interface LeaveQuestionProps {
  /** Whether leaving would ask, as the page is drawn now: an app is told of it before a finger goes back. */
  asks: boolean
  /**
   * What is asked if the page is left now; null when nothing would be lost. Called as it is about to be left, so it may
   * first put something in safety. `signingOut`: by signing out.
   */
  lost: (signingOut?: boolean) => Question | null
  /** Whether going from one address to the other leaves the page. */
  leaves: (from: Location, to: Location) => boolean
  /**
   * Set once what ends the page without a navigation (signing out) may go on, by a yes or with nothing to lose, until that
   * has failed: the browser then does not ask on its own.
   */
  agreed?: RefObject<boolean>
  /** The person has said yes, and the navigation goes on. */
  onLeave?: () => void
}

/**
 * Asks before the page it is on is left: by a navigation, back among them, and by what asks `mayLeave` (signing out,
 * another organization). A yes goes on with what was begun, the last of it if there was more than one; a no leaves all
 * as it was. When there is nothing to lose any more while it asks (an import has ended), the question goes and the
 * page stays. Closing the window is the browser's to ask about (`beforeunload`), and stays with the page.
 */
export function LeaveQuestion(props: LeaveQuestionProps) {
  const { asks, agreed } = props
  // (The check of navigations needs a data router; the app's is one.)
  const router = useContext(UNSAFE_DataRouterContext)
  const { ask, withdraw, asking, question } = useQuestion()
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  useAsksToLeave(asks)
  // (Once the page has noted it too: its own effects come after this one.)
  useEffect(() => {
    if (!asks) queueMicrotask(() => asking() && latest.current.lost() === null && withdraw())
  }, [asks, withdraw, asking])
  useEffect(
    () =>
      onMayLeave(
        async (signal, signingOut) => {
          const q = latest.current.lost(signingOut)
          if (!q) {
            if (agreed) agreed.current = true
            return true
          }
          // (Not the question of a navigation, which goes on: this one is told no.)
          if (asking()) return false
          signal?.addEventListener('abort', withdraw, { once: true })
          const yes = await ask(q)
          signal?.removeEventListener('abort', withdraw)
          if (signal?.aborted) return false
          if (agreed) agreed.current = yes
          return yes
        },
        () => {
          if (agreed) agreed.current = false
        },
      ),
    [ask, asking, withdraw, agreed],
  )
  return (
    <>
      {router && <Navigations latest={latest} ask={ask} withdraw={withdraw} />}
      {question}
    </>
  )
}

function Navigations({
  latest,
  ask,
  withdraw,
}: {
  latest: RefObject<LeaveQuestionProps>
  ask: (q: Question) => Promise<boolean>
  withdraw: () => void
}) {
  const why = useRef<Question | null>(null)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (!isAsking() || !latest.current.leaves(currentLocation, nextLocation)) return false
    why.current = latest.current.lost()
    return why.current !== null
  })
  // The navigation that waits for the answer: another may have come after the one the question was opened for. Null once
  // the page is gone.
  const waiting = useRef<typeof blocker | null>(null)
  const asking = useRef(false)
  useEffect(() => () => void (waiting.current = null), [])
  useEffect(() => {
    waiting.current = blocker
    if (blocker.state !== 'blocked') {
      // The app went on by a way that does not ask.
      if (asking.current) withdraw()
      return
    }
    if (asking.current) return
    asking.current = true
    void ask(why.current!).then((yes) => {
      asking.current = false
      const now = waiting.current
      if (now?.state !== 'blocked') return
      if (!yes) return now.reset()
      latest.current.onLeave?.()
      now.proceed()
    })
  }, [blocker, ask, withdraw, latest])
  return null
}
