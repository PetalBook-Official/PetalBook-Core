import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Navigate } from 'react-router'
import { api, setTermsNeeded, termsNeededOf } from '@/api/client'
import { applyAppSignIn, applySession, keys } from '@/api/hooks'
import type { SessionInfo } from '@/api/types'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { signInFailure } from '@/components/auth/signInFailure'
import { Button } from '@/components/ui/button'
import { textsStay } from '@/editor/unsentOf'
import { finishSignIn, keepsAtSignOut, type Finished } from '@/lib/shell'
import { useNotice } from '@/lib/useNotice'
import { ts } from '@/i18n/signin'

// The last step of a sign-in in an app (`client: "signin"`): the app takes it over, and the page's session becomes one
// made from the app's own. What it still needs (a new password, a passkey, terms) has its page, which stands in place of
// this one until it is done; this one then asks again.
export function FinishSignIn() {
  const qc = useQueryClient()
  const { text: error, attempt, stale, say, hold } = useNotice()
  const [busy, setBusy] = useState(true)
  // The sign-in is over on the server's side, or refused for good: another try of the same ends the same.
  const [over, setOver] = useState(false)
  const [gone, setGone] = useState(false)
  const running = useRef(false)

  const failed = (message: string) => {
    say(message)
    setBusy(false)
  }
  const take = async (answer: Finished) => {
    if ('needs' in answer) {
      const { needs } = answer
      if (needs !== 'terms')
        return void qc.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, hold: needs })
      const terms = termsNeededOf(answer.terms)
      return terms ? setTermsNeeded(terms) : failed(ts.finish.failed)
    }
    if (answer.result === 'failed') {
      setOver(OVER.includes(answer.code ?? ''))
      return failed(answer.code ? signInFailure(answer.code) : ts.finish.failed)
    }
    const session = await api.session(undefined, { tenant: null }).catch(() => null)
    if (!session?.user || session.client === 'signin') return failed(ts.finish.failed)
    applyAppSignIn(qc, session)
  }
  const taken = useEffectEvent(take)
  useEffect(() => {
    if (running.current) return
    running.current = true
    void finishSignIn().then((answer) => taken(answer))
  }, [])

  const again = () => {
    hold()
    setBusy(true)
    void finishSignIn().then(take)
  }
  const startAgain = async () => {
    setBusy(true)
    // Nothing is asked here, so nothing is lost: texts of an earlier time stay, and an app that would take them away is not
    // told. What is left of the sign-in on the server ends by itself.
    const keep = textsStay()
    if (!keep || keepsAtSignOut()) await api.logout(keep).catch(() => undefined)
    applySession(qc, null)
    setGone(true)
  }

  if (gone) return <Navigate to="/login" replace />
  const working = busy && !error
  return (
    <AuthLayout
      title={working ? ts.finish.title : ts.finish.failedTitle}
      intro={working ? ts.finish.help : undefined}
      step={working ? 'finishing' : 'failed'}
      depth={4}
    >
      {working ? (
        <Run />
      ) : (
        <>
          <FormNotice attempt={attempt} stale={stale}>
            {error}
          </FormNotice>
          {!over && (
            <Button type="button" size="lg" busy={busy} onClick={again}>
              {ts.finish.retry}
            </Button>
          )}
          <Button
            type="button"
            variant={over ? 'default' : 'outline'}
            size="lg"
            busy={over && busy}
            disabled={busy}
            onClick={() => void startAgain()}
          >
            {ts.finish.startAgain}
          </Button>
        </>
      )}
    </AuthLayout>
  )
}

const OVER = ['signin_expired', 'unauthenticated', 'app_refused', 'account_disabled', 'device_limit']

// The same run as on the way to a provider (GoingTo); it stands still with reduced motion.
function Run() {
  return (
    <div className="grid place-items-center py-3" role="status" aria-label={ts.finish.title} data-slot="finishing">
      <span className="h-0.5 w-20 overflow-hidden rounded-full bg-brand/20" aria-hidden="true">
        <span className="pb-going block h-full w-8 rounded-full bg-brand" />
      </span>
    </div>
  )
}
