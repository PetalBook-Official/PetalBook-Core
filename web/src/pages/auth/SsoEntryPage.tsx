import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { api, ApiError, providerStartUrl } from '@/api/client'
import { useSession } from '@/api/hooks'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { goingFrame, useGoing } from '@/components/auth/going'
import { GoingCancel } from '@/components/auth/GoingTo'
import { Field, FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useNotice } from '@/lib/useNotice'
import { safeReturn } from '@/lib/auth'
import { setPendingMethod } from '@/lib/lastAccount'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'

// A text link of this page: 40px high at least, for a finger on a phone or tablet.
const LINK =
  'inline-flex min-h-11 items-center self-start text-sm text-brand underline underline-offset-4 pb-press active:opacity-60'

// "Sign in with SSO" (3.6 d4): a work address only; its domain says which organization's identity provider to go
// to, and the address goes along as the hint. Whether anyone has an account is never asked.
export default function SsoEntryPage() {
  const session = useSession()
  const [params] = useSearchParams()
  const ret = safeReturn(params.get('return'))
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const { text: error, attempt, stale, say: setError, hold, settle } = useNotice()
  // Back from the provider's page, or stopped on the way: the form can be sent again.
  const going = useGoing(useCallback(() => setBusy(false), []))
  const messageRef = useRef<HTMLParagraphElement>(null)

  // A new message takes focus, so it is read out and keyboard users are where it is.
  useEffect(() => {
    if (error) messageRef.current?.focus()
  }, [error, attempt])

  if (session.isPending) return <AuthFallback />
  if (session.isError)
    return (
      <ErrorState
        message={t.fmt.labeled(t.auth.loadFailed, session.error.message)}
        onRetry={() => void session.refetch()}
        error={session.error}
      />
    )
  if (session.data.mode === 'single') return <Navigate to="/" replace />
  if (session.data.user) return <Navigate to={ret} replace />

  const back = ret === '/' ? '/login' : `/login?return=${encodeURIComponent(ret)}`

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const address = email.trim()
    if (busy || !address) return
    if (!address.includes('@')) {
      setError(ts.ssoEntry.needAddress)
      return
    }
    hold()
    setBusy(true)
    try {
      const { sso } = await api.discover(address)
      if (!sso) {
        setError(ts.ssoEntry.notFound)
        setBusy(false)
        return
      }
      setPendingMethod({ type: 'sso', kind: sso.kind, slug: sso.slug, name: sso.name })
      settle()
      going.go({ ...sso, org: true })
      window.location.assign(providerStartUrl(sso.kind, sso.slug, ret, address))
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === 'rate_limited')
        setError(ts.login.rateLimited(t.auth.wait(err.retryAfter ?? 60)))
      else setError(err instanceof ApiError ? err.message : t.login.failed)
    }
  }

  if (going.to)
    return (
      <AuthLayout title={ts.ssoEntry.title} {...goingFrame(going.to)}>
        <GoingCancel
          onCancel={() => {
            going.cancel()
            setBusy(false)
          }}
        />
      </AuthLayout>
    )
  return (
    <AuthLayout title={ts.ssoEntry.title} intro={ts.ssoEntry.intro} step="address" depth={0}>
      <FormNotice focusRef={messageRef} attempt={attempt} stale={stale}>
        {error}
      </FormNotice>
      <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={ts.ssoEntry.email}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-10"
          autoFocus
          required
        />
        <Button type="submit" className="h-10" busy={busy} disabled={!email.trim()}>
          {busy ? ts.login.finding : ts.login.next}
        </Button>
      </form>
      <Link to={back} className={LINK}>
        {ts.ended.backToSignIn}
      </Link>
    </AuthLayout>
  )
}
