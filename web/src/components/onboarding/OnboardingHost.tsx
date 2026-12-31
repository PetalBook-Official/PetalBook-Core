import { useEffect, useRef, type ComponentProps } from 'react'
import { useLocation } from 'react-router'
import { useConsoleAccess } from '@/api/admin'
import { useSession, useSpaces } from '@/api/hooks'
import { administers } from '@/lib/access'
import { chunk } from '@/lib/chunk'
import {
  readOnboarding,
  requestOnboarding,
  useOnboardingRequest,
  usePrefsSettled,
  writeOnboarding,
} from '@/lib/onboarding'
import { answerKeep, useKeepOffer } from '@/lib/keepAsked'
import { keepHere, useCopyAsk, useCopyShown } from '@/lib/copyRun'
import { KeepOffer } from './KeepOffer'
import { useRepoGuide } from './useRepoGuide'

// The tour and the guide are loaded when they are first wanted, not with the app.
const Tour = chunk<ComponentProps<typeof import('./Tour').Tour>>(() =>
  import('./Tour').then((m) => ({ default: m.Tour })),
)
const CopyAsk = chunk<ComponentProps<typeof import('./CopyAsk').CopyAsk>>(() =>
  import('./CopyAsk').then((m) => ({ default: m.CopyAsk })),
)
const RepoGuideDialog = chunk<ComponentProps<typeof import('./RepoGuideDialog').RepoGuideDialog>>(() =>
  import('./RepoGuideDialog').then((m) => ({ default: m.RepoGuideDialog })),
)

// Starts the tour on the first sign-in of a person who has not done or skipped it (once the spaces are known, so the
// repository step is right), and shows it or the repository guide whenever "Help" or a notice asks.
export function OnboardingHost() {
  const user = useSession().data?.user
  const spaces = useSpaces()
  const request = useOnboardingRequest()
  const { pathname } = useLocation()
  const guide = useRepoGuide()
  // The tour waits for the person's file (or for its read to have failed): this browser may not have their copy yet.
  const prefsKnown = usePrefsSettled()
  const started = useRef<string | null>(null)
  const { open } = useConsoleAccess()
  const admin = open && administers(user)
  // Not over the administration or the settings, which are where a person goes on purpose.
  const personal = useKeepOffer()
  const copy = useCopyAsk()
  const copyShown = useCopyShown()
  const calm = !pathname.startsWith('/admin') && !pathname.startsWith('/settings')
  useEffect(() => {
    if (!user || !spaces.isSuccess || !calm || !prefsKnown || started.current === user.id) return
    started.current = user.id
    if (readOnboarding(user.id) === null) requestOnboarding({ kind: 'tour', auto: true })
  }, [user, spaces.isSuccess, calm, prefsKnown])
  // What was asked is not asked again by the next person on this page, nor after a sign-out.
  useEffect(() => () => requestOnboarding(null), [])
  // The tour was done elsewhere, or skipped before that step: the question is shown alone, once the start has settled.
  const alone = !!user && !request && calm && prefsKnown && readOnboarding(user.id) !== null
  if (!user) return null
  if (!request)
    return (
      <>
        <KeepOffer space={alone ? personal : null} />
        {/* One question after the other. */}
        {alone && copy && !copyShown && personal === null && <CopyAsk asked={copy} onUnread={() => undefined} />}
      </>
    )
  const close = (finished: boolean) => {
    // Who leaves the tour before the page about this device has said that they want no more questions.
    if (request.kind === 'tour' && !finished && personal !== null) answerKeep(personal, false)
    if (request.kind === 'tour' && !finished && copy !== null) void keepHere(copy.who)
    // However it ended, the person has seen it: done if they went to the end, skipped otherwise.
    if (request.kind === 'tour' && (request.auto || readOnboarding(user.id) === null))
      writeOnboarding(user.id, finished ? 'done' : 'skipped')
    requestOnboarding(null)
  }
  // (Not read, it has not been seen: a tour that starts by itself does so another time.)
  const drop = () => requestOnboarding(null)
  return request.kind === 'tour' ? (
    <Tour admin={admin} repo={!!guide.note} personal={personal} copy={copy} onClose={close} onUnread={drop} />
  ) : (
    <RepoGuideDialog onClose={drop} onUnread={drop} />
  )
}
