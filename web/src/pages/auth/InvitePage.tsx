import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { applySignIn, useAuthProviders, useSession } from '@/api/hooks'
import { useAcceptInviteAsAccount } from '@/api/organizations'
import type { InviteAccount, InviteCheck, PublicProvider, SignInAnswer } from '@/api/types'
import { AccountMade } from '@/components/auth/AccountMade'
import { AuthBars, AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout, OrDivider } from '@/components/auth/AuthLayout'
import { CaptchaField, useCaptcha } from '@/components/auth/Captcha'
import { EmailCodeStep } from '@/components/auth/EmailCodeStep'
import { useInviteCode } from '@/components/auth/useInviteCode'
import { ProviderActions, QUIET } from '@/components/auth/ProviderButtons'
import { goingFrame, useGoing } from '@/components/auth/going'
import { GoingCancel } from '@/components/auth/GoingTo'
import { nativeOf, signsInByShell } from '@/lib/shell'
import { Field, FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useNotice } from '@/lib/useNotice'
import { forgetFragmentToken, fragmentToken } from '@/lib/auth'
import { clearPendingMethod } from '@/lib/lastAccount'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { tu } from '@/i18n/usage'
import { torg } from '@/i18n/orgs'

// The invite token comes from the address (`/invite#<token>`) or is pasted. It
// is checked with the server before the person is asked for anything.
export default function InvitePage() {
  const session = useSession()
  if (session.isPending) return <AuthFallback />
  if (session.isError)
    return (
      <ErrorState
        place="screen"
        message={session.error.message}
        onRetry={() => void session.refetch()}
        error={session.error}
      />
    )
  if (session.data.mode === 'single') return <Navigate to="/" replace />
  return <InviteForm />
}

type Check =
  | { state: 'none' }
  | { state: 'captcha' }
  | { state: 'checking' }
  | { state: 'ok'; invite: InviteCheck }
  | { state: 'invalid' }
  | { state: 'error'; message: string }

function InviteForm() {
  const me = useSession().data?.user
  // A person who is signed in may accept it as themself (an invitation makes a membership of an account that exists);
  // the form that makes a new account stays behind "use another account".
  const [other, setOther] = useState(false)
  const providers = useAuthProviders()
  const list = providers.data?.sso ? providers.data.providers : []
  const captcha = useCaptcha('invite')
  // The server refused a password because only single sign-on may create accounts.
  const [ssoOnly, setSsoOnly] = useState(false)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [fromLink] = useState(() => fragmentToken('invite'))
  const [pasted, setPasted] = useState('')
  const [checkedToken, setCheckedToken] = useState(fromLink)
  // The token a right code gave: it stands for the link's own wherever that is sent, for 30 minutes.
  const [proved, setProved] = useState('')
  const token = proved || checkedToken
  // Bumped when a token is pasted again, so the same one is checked again.
  const [attempt, setAttempt] = useState(0)
  const [check, setCheck] = useState<Check>(fromLink ? { state: 'checking' } : { state: 'none' })
  const [made, setMade] = useState<SignInAnswer | null>(null)
  const [name, setName] = useState('')
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const notice = useNotice()
  const { text: error, say: setError, hold, settle } = notice
  const [fieldError, setFieldError] = useState<{ name?: string; password?: string }>({})
  const messageRef = useRef<HTMLParagraphElement>(null)

  // One check per token, as soon as there is one and the captcha is known: when the server wants a captcha for it,
  // the person solves it first (`captcha` state).
  const ready = captcha.asked
  const runCheck = (signal?: AbortSignal) => {
    const sent = captcha.value()
    return api.checkInvite(checkedToken, sent, signal).then(
      (invite) => {
        setCheck({ state: 'ok', invite })
        // What the invite starts the form with: an administrator's own words win, so only what is still empty is filled.
        setName((v) => v || invite.name || '')
        // A challenge is used once, right or wrong: the form below needs its own.
        if (sent) void captcha.refresh()
      },
      (e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        if (e instanceof ApiError && e.code === 'captcha_failed') {
          setCheck({ state: 'captcha' })
          setError(sent ? ts.captcha.failed : ts.captcha.required)
          void captcha.refresh(undefined, true)
        } else if (e instanceof ApiError && e.code === 'rate_limited')
          setCheck({ state: 'error', message: ts.login.rateLimited })
        else
          setCheck(
            e instanceof ApiError && e.code === 'not_found'
              ? { state: 'invalid' }
              : { state: 'error', message: e instanceof ApiError ? e.message : t.auth.failed },
          )
      },
    )
  }
  useEffect(() => {
    // Waiting for the person to solve the captcha (the screen below says so) is not a check.
    if (!checkedToken || !ready || captcha.missing) return
    const ctl = new AbortController()
    void runCheck(ctl.signal)
    return () => ctl.abort()
    // Once per token (or a pasted one again), when the captcha is known; not at every key of an answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkedToken, attempt, ready])
  useEffect(() => {
    if (error) messageRef.current?.focus()
  }, [error, notice.attempt])
  useEffect(() => () => forgetFragmentToken('invite'), [])

  // Reads the link's own token again: the one a code gave ran out, or the invitation is not as it was read.
  const recheck = (why = '') => {
    setProved('')
    code.reset()
    setError(why)
    setCheck({ state: 'checking' })
    setAttempt((n) => n + 1)
  }
  // "Not found" after the code step may be the page's own token running out, not the invitation.
  const gone = () => (proved ? recheck(ts.inviteAddress.expired) : setCheck({ state: 'invalid' }))
  const code = useInviteCode({
    token: checkedToken,
    onStale: () => recheck(),
    onProved: (answer) => {
      setError('')
      setProved(answer.token)
      setCheck((c) =>
        c.state === 'ok' ? { state: 'ok', invite: { ...c.invite, proof: 'done', account: answer.account } } : c,
      )
    },
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    hold()
    const problems: typeof fieldError = {}
    if (pass.length < 8) problems.password = t.auth.tooShort
    else if (pass !== again) problems.password = t.auth.mismatch
    setFieldError(problems)
    if (Object.keys(problems).length) return settle()
    setBusy(true)
    const sent = captcha.value()
    try {
      const answer = await api.acceptInvite({
        token,
        name: name.trim() || undefined,
        password: pass,
        ...(sent ? { captcha: sent } : {}),
      })
      // Without a verified address the username is the way back in: the person is told it first.
      if (!answer.user.emailVerified) return setMade(answer)
      applySignIn(qc, answer)
      navigate('/', { replace: true })
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === 'captcha_failed') {
        setError(sent ? ts.captcha.failed : ts.captcha.required)
        void captcha.refresh()
      } else if (err instanceof ApiError && err.code === 'local_login_refused') setSsoOnly(true)
      else if (err instanceof ApiError && err.code === 'sign_in_required') holder('exists')
      else if (err instanceof ApiError && err.code === 'account_in_recycle_bin') holder('deleted')
      else if (err instanceof ApiError && err.code === 'invite_code_required') recheck()
      else if (err instanceof ApiError && err.code === 'rate_limited') setError(ts.login.rateLimited)
      else if (err instanceof ApiError && err.code === 'not_found') gone()
      else if (err instanceof ApiError && (err.code === 'invalid' || err.code === 'content_refused'))
        setFieldError({ name: err.message })
      else setError(err instanceof ApiError ? err.message : t.auth.failed)
      settle()
    }
  }

  // The server said who holds the address while the form was open.
  const holder = (account: InviteAccount) => {
    setError('')
    setCheck((c) => (c.state === 'ok' ? { state: 'ok', invite: { ...c.invite, account } } : c))
  }

  const going = useGoing(undefined, setError, () => navigate('/', { replace: true }))
  const sso = async (p: PublicProvider) => {
    setError('')
    if (signsInByShell()) {
      clearPendingMethod()
      return going.go(p, { provider: p.slug, invite: token, ...nativeOf(p) }, '')
    }
    try {
      const { url } = await api.providerStart(p.kind, p.slug, { intent: 'invite', token, return: '/' })
      // A failure is about this provider, not about one the sign-in page left for.
      clearPendingMethod()
      window.location.assign(url)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'not_found') gone()
      else if (err instanceof ApiError && err.code === 'invite_code_required') recheck()
      else setError(err instanceof ApiError ? err.message : t.auth.failed)
    }
  }

  if (made) return <AccountMade title={t.invite.title} answer={made} />
  if (going.to) {
    return (
      <AuthLayout title={t.invite.title} {...goingFrame(going.to)}>
        <GoingCancel onCancel={going.cancel} />
      </AuthLayout>
    )
  }
  if (check.state === 'none') {
    return (
      <AuthLayout title={t.invite.title} intro={t.invite.noToken} step="token" depth={0}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setProved('')
            code.reset()
            setCheckedToken(pasted.trim())
            setCheck({ state: 'checking' })
            setAttempt((n) => n + 1)
          }}
        >
          <Field
            label={t.invite.tokenLabel}
            value={pasted}
            data-secret=""
            onChange={(e) => setPasted(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            required
          />
          <CaptchaField captcha={captcha} />
          <Button type="submit" disabled={!pasted.trim() || captcha.missing}>
            {t.invite.check}
          </Button>
        </form>
      </AuthLayout>
    )
  }
  if (check.state === 'captcha' || (check.state === 'checking' && ready && captcha.missing)) {
    return (
      <AuthLayout title={t.invite.title} intro={t.invite.noToken} step="captcha" depth={1}>
        <FormNotice focusRef={messageRef} attempt={notice.attempt} stale={notice.stale}>
          {error}
        </FormNotice>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError('')
            setCheck({ state: 'checking' })
            void runCheck()
          }}
        >
          <CaptchaField captcha={captcha} />
          <Button type="submit" disabled={captcha.missing}>
            {t.invite.check}
          </Button>
        </form>
      </AuthLayout>
    )
  }
  if (check.state === 'checking') {
    return (
      <AuthLayout title={t.invite.title} intro={t.invite.checking} step="checking" depth={1}>
        <AuthBars />
      </AuthLayout>
    )
  }
  if (check.state === 'invalid' || check.state === 'error') {
    return (
      <AuthLayout title={t.invite.title} step="refused" depth={1}>
        <FormNotice focusRef={messageRef}>{check.state === 'invalid' ? t.invite.invalid : check.message}</FormNotice>
        <Button type="button" variant="outline" onClick={() => setCheck({ state: 'none' })}>
          {t.invite.tokenLabel}
        </Button>
      </AuthLayout>
    )
  }

  const { invite } = check
  const email = invite.email ?? ''
  // A person who is signed in is offered the account they have, first.
  const asMe = !!(me && invite.tenant && !other)
  const view = asMe
    ? 'account'
    : invite.proof === 'code'
      ? code.entering
        ? 'code'
        : 'confirm'
      : invite.proof === 'done' && (invite.account === 'exists' || invite.account === 'deleted')
        ? invite.account
        : 'form'
  const providerButtons = (divider: boolean) =>
    list.length > 0 && (
      <>
        {divider && <OrDivider />}
        <ProviderActions providers={list} label={ts.inviteSso.withProvider} onPick={(p) => void sso(p)} />
      </>
    )
  const signIn = (
    <Button type="button" variant="outline" className="min-h-10" render={<Link to="/login" />} nativeButton={false}>
      {torg.accept.signIn}
    </Button>
  )

  return (
    <AuthLayout
      step={view}
      depth={view === 'form' || view === 'account' || view === 'confirm' ? 1 : 2}
      title={t.invite.title}
      intro={t.fmt.sentences(t.invite.role(t.roles[invite.role]), t.invite.expires(absoluteTime(invite.expires)))}
    >
      <FormNotice focusRef={messageRef} attempt={notice.attempt} stale={notice.stale}>
        {error}
      </FormNotice>
      {view === 'account' && (
        <AcceptAsAccount
          token={token}
          org={invite.tenant!.name}
          username={me!.username}
          onGone={proved ? gone : undefined}
          onOther={() => setOther(true)}
        />
      )}
      {view === 'confirm' && (
        <div className="flex flex-col gap-4" data-slot="invite-confirm">
          <p className="text-center text-sm text-balance break-words text-muted-foreground">
            {ts.inviteAddress.confirm(email)}
          </p>
          <FormNotice attempt={code.notice.attempt} stale={code.notice.stale}>
            {code.notice.text}
          </FormNotice>
          <Button type="button" className="min-h-10" busy={code.sending} onClick={() => void code.send()}>
            {code.sending ? ts.emailCode.sending : ts.inviteAddress.send}
          </Button>
          <button type="button" className={QUIET} onClick={code.enter} disabled={code.sending}>
            {ts.inviteAddress.haveCode}
          </button>
          {providerButtons(true)}
        </div>
      )}
      {view === 'code' && (
        <EmailCodeStep
          address={email}
          lead={code.sent ? undefined : ts.inviteAddress.enter(email)}
          onSubmit={(c) => void code.finish(c)}
          onResend={() => void code.send()}
          resendIn={code.resendIn}
          busy={code.checking}
          error={code.notice.text}
          attempt={code.notice.attempt}
          stale={code.notice.stale}
          info={code.info}
          others={
            list.length > 0 ? (
              <ProviderActions providers={list} label={ts.inviteSso.withProvider} onPick={(p) => void sso(p)} />
            ) : undefined
          }
        />
      )}
      {(view === 'exists' || view === 'deleted') && (
        <div className="flex flex-col gap-4" data-slot={`invite-${view}`}>
          <p role="status" className="text-center text-sm text-balance break-words">
            {view === 'deleted'
              ? ts.inviteAddress.deleted(email)
              : invite.tenant
                ? ts.inviteAddress.exists(email)
                : ts.inviteAddress.existsOnly(email)}
          </p>
          {view === 'exists' &&
            (me ? (
              <Button type="button" className="min-h-10" render={<Link to="/" />} nativeButton={false}>
                {ts.inviteAddress.open}
              </Button>
            ) : (
              <Button type="button" className="min-h-10" render={<Link to="/login" />} nativeButton={false}>
                {torg.accept.signIn}
              </Button>
            ))}
        </div>
      )}
      {view === 'form' && (
        <>
          {(invite.name || email) && (
            <div
              className="grid gap-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
              role="note"
              data-slot="invite-prefill"
            >
              {invite.name && <p>{tu.invite.prefilled}</p>}
              {email && (
                <p className="text-xs break-words text-muted-foreground">
                  {invite.proof === 'off' ? ts.inviteAddress.off(email) : tu.invite.email(email)}
                </p>
              )}
            </div>
          )}
          {invite.proof === 'off' && !me && (
            <div className="grid gap-2" data-slot="invite-have-account">
              <p className="text-center text-sm text-muted-foreground">{ts.inviteAddress.haveAccount}</p>
              {signIn}
            </div>
          )}
          <FormNotice>{ssoOnly ? ts.inviteSso.ssoOnly : ''}</FormNotice>
          {!ssoOnly && (
            <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
              <Field
                label={t.auth.nameOptional}
                error={fieldError.name}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                autoFocus
              />
              <Field
                label={t.auth.password}
                help={t.auth.passwordHelp}
                error={fieldError.password}
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                autoComplete="new-password"
                required
              />
              <Field
                label={t.auth.confirmPassword}
                type="password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                autoComplete="new-password"
                required
              />
              <CaptchaField captcha={captcha} disabled={busy} />
              <Button type="submit" busy={busy} disabled={captcha.missing}>
                {busy ? t.invite.submitting : t.invite.submit}
              </Button>
            </form>
          )}
          {providerButtons(!ssoOnly)}
        </>
      )}
    </AuthLayout>
  )
}

// The invitation, accepted by the person who is signed in: their account joins the organization with the invitation's
// role, and nothing of the account changes.
function AcceptAsAccount({
  token,
  org,
  username,
  onGone,
  onOther,
}: {
  token: string
  org: string
  username: string
  // Set while `token` is the one a code gave: "not found" then asks for the link to be read again.
  onGone?: () => void
  onOther: () => void
}) {
  const accept = useAcceptInviteAsAccount()
  const { text: error, attempt, stale, say: setError, hold } = useNotice()
  if (accept.isSuccess)
    return (
      <div className="grid gap-3" data-slot="invite-accepted">
        <p role="status" className="text-sm">
          {torg.accept.done(org)}
        </p>
        <Button type="button" render={<Link to="/" />}>
          {torg.accept.open}
        </Button>
      </div>
    )
  return (
    <div className="flex flex-col gap-3" data-slot="invite-accept-account">
      <h2 className="text-base font-medium break-words">{torg.accept.heading(org)}</h2>
      <p className="text-sm text-muted-foreground">{torg.accept.asYou(username)}</p>
      <FormNotice attempt={attempt} stale={stale}>
        {error}
      </FormNotice>
      <Button
        type="button"
        className="min-h-10"
        busy={accept.isPending}
        onClick={() => {
          hold()
          accept.mutate(token, {
            onError: (e) => {
              if (onGone && e instanceof ApiError && e.code === 'not_found') return onGone()
              setError(e instanceof ApiError ? e.message : t.auth.failed)
            },
          })
        }}
      >
        {accept.isPending ? torg.accept.joining : torg.accept.button(org)}
      </Button>
      <Button type="button" variant="ghost" className="min-h-10" onClick={onOther}>
        {torg.accept.other}
      </Button>
    </div>
  )
}
