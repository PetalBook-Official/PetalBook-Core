import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { Building2 } from 'lucide-react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, providerStartUrl } from '@/api/client'
import { applySignIn, useAuthProviders, useSession } from '@/api/hooks'
import type {
  AuthProviders,
  DiscoveredSSO,
  EmailCodeSignup,
  EndedReason,
  JoinStatus,
  PublicProvider,
  SignInAnswer,
} from '@/api/types'
import { AccountCard } from '@/components/auth/AccountCard'
import { EmailCodeStep } from '@/components/auth/EmailCodeStep'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout, OrDivider } from '@/components/auth/AuthLayout'
import { CaptchaField, useCaptcha } from '@/components/auth/Captcha'
import { Field, FormMessage, FormNotice } from '@/components/auth/Field'
import { goingFrame, useGoing } from '@/components/auth/going'
import { GoingCancel } from '@/components/auth/GoingTo'
import { PasskeyButton } from '@/components/auth/PasskeyButton'
import { ProviderLinks, TILE, TILE_MARK, TileGrid, providerButtonClass } from '@/components/auth/ProviderButtons'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { ErrorState, Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { useNotice } from '@/lib/useNotice'
import { safeReturn } from '@/lib/auth'
import { hostReturn, useTenantHost } from '@/lib/orgHost'
import { HostReturn } from './hostReturn'
import {
  lastAccount,
  rememberAccount,
  rememberWayIn,
  setPendingMethod,
  wayInFor,
  type LastAccount,
  type LastMethod,
} from '@/lib/lastAccount'
import { lang, t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { tm } from '@/i18n/mail'
import { useAuthTenant } from './authTenant'

// The sentence for a `?sso_error=` code. Own keys only: a code like `constructor` is not a message.
export const ssoErrorMessage = (code: string | null): string =>
  code ? (Object.hasOwn(ts.ssoErrors, code) ? ts.ssoErrors[code] : ts.ssoErrors.unknown) : ''

// A text link or button of this page: 40px high at least, for a finger on a phone or tablet.
const LINK =
  'inline-flex min-h-11 items-center self-start text-sm text-brand underline underline-offset-4 pb-press active:opacity-60'

// The sign-in page's own address with `return`, and `other=1` while the person chose another account.
function loginHref(ret: string, other: boolean, extra?: Record<string, string>): string {
  const q = new URLSearchParams()
  if (ret !== '/') q.set('return', ret)
  if (other) q.set('other', '1')
  for (const [k, v] of Object.entries(extra ?? {})) q.set(k, v)
  const s = q.toString()
  return s ? `/login?${s}` : '/login'
}

// Whether the person's last way of signing in can still be used here.
function usable(m: LastMethod, p: AuthProviders): boolean {
  if (m.type === 'password') return p.local
  if (m.type === 'passkey') return p.passkey
  if (m.type === 'email') return !!p.emailCode
  return p.sso && p.providers.some((x) => x.kind === m.kind && x.slug === m.slug)
}

// How deep each step of the page is: the card moves on to a deeper one and back to a shallower one.
const DEPTH = { identify: 0, password: 1, code: 1, sso: 1, signup: 2, requested: 3 } as const

// The pages a person goes on to from here are read ahead once this one is at rest, so going there shows no wait.
function useReadAhead() {
  useEffect(() => {
    const read = () => {
      void import('./MailPages')
      void import('./SsoEntryPage')
    }
    const timer = setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(read) : read()), 1500)
    return () => clearTimeout(timer)
  }, [])
}

export default function LoginPage() {
  const session = useSession()
  const [params, setParams] = useSearchParams()
  // "Use another account" (and the way back from a disabled one): the ordinary page, with nothing about the last
  // person. It is in the address (`other=1`), so it holds for this visit whatever the session says when it is read
  // again, or when the page is mounted afresh; signing in leaves the page.
  const other = params.get('other') === '1'
  const dismiss = () =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.set('other', '1')
        return next
      },
      { replace: true },
    )
  const ret = safeReturn(params.get('return'))
  const signedIn = session.data?.mode === 'accounts' && !!session.data.user
  const needsProviders = session.data?.mode === 'accounts' && !session.data.setup && !signedIn
  // `?tenant={slug}`, or the organization whose host this is: the page of one organization, with its providers, mode and
  // captcha.
  const tenant = useAuthTenant()
  const providers = useAuthProviders(needsProviders, tenant)

  if (session.isPending) return <AuthFallback />
  if (session.isError)
    return (
      <ErrorState
        message={t.fmt.labeled(t.auth.loadFailed, session.error.message)}
        onRetry={() => void session.refetch()}
      />
    )
  const s = session.data
  // Nothing to sign in to, or already signed in, or nobody exists yet.
  if (s.mode === 'single') return <Navigate to="/" replace />
  if (s.setup) return <Navigate to="/setup" replace />
  if (s.user) {
    // A sign-in that began on an organization's own host comes back here with its address: the session goes there.
    const back = hostReturn(params.get('return'), s.user.tenants)
    if (back) return <HostReturn back={back} />
    // A restricted session (an account the site's administrator disabled) has one page, at the root.
    return <Navigate to={s.restricted ? '/' : ret} replace />
  }
  const reason = other ? null : (s.endedReason ?? null)
  // A disabled account is told so, and nothing about it is offered: no name, no form.
  if (reason === 'disabled') return <DisabledNotice ret={ret} />
  if (providers.isPending) return <AuthFallback />
  if (providers.isError)
    return (
      <ErrorState
        message={t.fmt.labeled(ts.login.loadFailed, providers.error.message)}
        onRetry={() => void providers.refetch()}
      />
    )
  return (
    <LoginForm
      key={reason ? 'ended' : 'plain'}
      reason={reason}
      account={reason ? lastAccount() : null}
      onOther={dismiss}
      other={other}
      ret={ret}
      providers={providers.data}
      ssoError={params.get('sso_error')}
      local={params.get('local') === '1'}
      tenant={tenant}
    />
  )
}

// The account of a person whose account was switched off: the message and the way back, nothing else.
function DisabledNotice({ ret }: { ret: string }) {
  const messageRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => messageRef.current?.focus(), [])
  return (
    <AuthLayout title={t.login.title}>
      <FormMessage focusRef={messageRef}>{ts.ended.disabled}</FormMessage>
      <Link to={loginHref(ret, true)} className={LINK}>
        {ts.ended.backToSignIn}
      </Link>
    </AuthLayout>
  )
}

function LoginForm({
  reason,
  account,
  onOther,
  other,
  ret,
  providers,
  ssoError,
  local,
  tenant,
}: {
  // Why the last session ended, and who it was (when this browser knows): the page then speaks to that person.
  reason: EndedReason | null
  account: LastAccount | null
  onOther: () => void
  // The person chose another account on this visit: the addresses this page links to keep saying so.
  other: boolean
  ret: string
  providers: AuthProviders
  ssoError: string | null
  local: boolean
  // The organization the page is opened for (`?tenant=`), if any.
  tenant?: string
}) {
  const qc = useQueryClient()
  const tenantHost = useTenantHost()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const returnParam = params.get('return')
  const list = providers.providers
  // The person the page speaks to, if their last way of signing in still works here; until they asked for a code (the
  // code step is the ordinary page's).
  const [leftReturning, setLeftReturning] = useState(false)
  const returning = account && !leftReturning && usable(account.method, providers) ? account : null
  // With no enabled provider the page is the form alone, whatever else the answer says.
  const mode = list.length === 0 ? 'local_only' : providers.loginMode
  const showButtons = list.length > 0 && providers.sso && mode !== 'local_only'
  // A page that sends people on to the provider never does it for someone who asked for the form, or who just came back from a failure.
  const redirecting = mode === 'sso_redirect' && list.length === 1 && !local && !ssoError && !returning
  const toLocal = useCallback(
    () => void navigate(loginHref(ret, other, { local: '1' }), { replace: true }),
    [navigate, ret, other],
  )
  // On the way to a provider. A page that sent the person on by itself shows its form when they come back to it.
  const going = useGoing(redirecting ? toLocal : undefined)
  useReadAhead()
  // `sso_first` folds the form behind a link; `sso_redirect` has it only on `?local=1`.
  const formByDefault = mode === 'dual' || mode === 'local_only' || (mode === 'sso_redirect' && local) || local
  // Derived, not stored: the same form stays mounted when `?local=1` is added to the address.
  const [openedByClick, setOpenedByClick] = useState(false)
  const formOpen = formByDefault || openedByClick

  useEffect(() => {
    if (redirecting) {
      setPendingMethod({ type: 'sso', kind: list[0].kind, slug: list[0].slug, name: list[0].name })
      window.location.assign(providerStartUrl(list[0].kind, list[0].slug, ret))
    }
  }, [redirecting, list, ret])

  const [username, setUsername] = useState(returning?.username ?? '')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  // What the page says; while another try is on its way the last message stays, dimmed (`hold`), until the answer.
  const notice = useNotice(ssoErrorMessage(ssoError))
  const { text: error, attempt, say: setError, hold, settle } = notice
  // Set when the password was right and the account must use a passkey.
  const [passkeyOnly, setPasskeyOnly] = useState(false)
  // When the server says to wait, until when (ms since the epoch), and what time it is now.
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const messageRef = useRef<HTMLParagraphElement>(null)
  const remaining = Math.max(0, Math.ceil((until - now) / 1000))
  const returningPassword = returning?.method.type === 'password'
  // Address first (signin.emailFirst, on by default; and 3.6 d4's routed domains): the address or username, then the
  // step the address leads to, decided from answers that are the same whether an account has it (docs/api.md,
  // "The sign-in page: the address first"): the organization's single sign-on its domain routes to, else a mailed
  // code where codes are on, else the password.
  const identifierFirst = !!providers.identifierFirst
  const [step, setStep] = useState<'identify' | 'sso' | 'code' | 'signup' | 'requested' | 'password'>(
    identifierFirst ? 'identify' : 'password',
  )
  // The code step: what is being checked, its message, a line about a new code, and when another may be sent.
  const [codeBusy, setCodeBusy] = useState(false)
  const codeNotice = useNotice()
  const { say: setCodeError, hold: holdCode, settle: settleCode } = codeNotice
  const [codeInfo, setCodeInfo] = useState('')
  const [resendUntil, setResendUntil] = useState(0)
  // A right code for an address with no account: the sign-up it may go on to; and the request to join it became.
  const [signup, setSignup] = useState<EmailCodeSignup | null>(null)
  const [requested, setRequested] = useState<JoinStatus | null>(null)
  // Where the address signs in, when its domain has a single sign-on.
  const [found, setFound] = useState<DiscoveredSSO | null>(null)
  const [finding, setFinding] = useState(false)
  // The "Continue with" of the SSO step takes focus, as a field would: it is the step's one action.
  const ssoLinkRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (step === 'sso') ssoLinkRef.current?.focus()
  }, [step])
  // Someone who is back is asked about by name from the start. Otherwise the captcha is asked for no name up front, so
  // a site whose rule is "always" shows it with the first field; one asked for by a name's failures comes with the
  // refusal.
  const captcha = useCaptcha('login', {
    auto: formOpen && !redirecting && !returningPassword,
    tenant,
  })
  const resendIn = Math.max(0, Math.ceil((resendUntil - now) / 1000))
  const askCaptcha = captcha.refresh
  useEffect(() => {
    if (returningPassword) void askCaptcha(username.trim().toLowerCase())
    // Once, for the person the page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returningPassword])
  const askedFor = useRef('')

  // One clock for the wait the server asked for and the wait before another code.
  useEffect(() => {
    const deadline = Math.max(until, resendUntil)
    // Also for a wait that is over by now: the page may still show the time from before its end.
    if (deadline === 0) return
    const timer = setInterval(() => {
      // Read once: with a second read, the clock could stop while the page still shows a second to go.
      const at = Date.now()
      setNow(at)
      if (at >= deadline) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [until, resendUntil])

  // A new message takes focus, so it is read out and keyboard users are where it is.
  useEffect(() => {
    if (error) messageRef.current?.focus()
  }, [error, attempt])

  // The captcha depends on the username (failures are counted per name): ask again when the field is left with another one.
  const usernameLeft = () => {
    const name = username.trim().toLowerCase()
    if (!name || name === askedFor.current) return
    askedFor.current = name
    void captcha.refresh(name)
  }

  // A refusal to wait: the countdown and the message.
  const waitFor = (err: ApiError) => {
    const wait = err.retryAfter ?? 60
    const at = Date.now()
    setNow(at)
    setUntil(at + wait * 1000)
    setError(ts.login.rateLimited(t.auth.wait(wait)))
  }

  const toPassword = () => {
    setStep('password')
    usernameLeft()
  }

  // Sends a code to the address (the answer is the same whether an account has it): the code step, with the wait
  // before another. With `route` (the Continue), a domain routed to a single sign-on answers where instead, and no code
  // goes out: the SSO step. A refusal is the caller's.
  const sendCode = async (address: string, route = false) => {
    const sent = captcha.value()
    const r = await api.emailCodeBegin({
      email: address,
      lang,
      ...(sent ? { captcha: sent } : {}),
      ...(tenant ? { tenant } : {}),
      ...(route ? { route } : {}),
    })
    if (r.sso) {
      setFound(r.sso)
      setStep('sso')
      return
    }
    // The answer was spent: another code needs a new one.
    if (sent) void captcha.refresh(address.toLowerCase())
    const at = Date.now()
    setNow(at)
    setResendUntil(at + r.resendAfter * 1000)
    setCodeError('')
    setStep('code')
  }

  // A refusal of the address step that is about the address: its domain's single sign-on, the captcha, a wait.
  // Whether the step's message (`say`) was set.
  const refusedAddress = (err: unknown, address: string, say: (m: string) => void = setError): boolean => {
    if (!(err instanceof ApiError)) return false
    if (err.code === 'sso_required') {
      const sso = (err.body as { sso?: DiscoveredSSO } | undefined)?.sso
      if (sso) {
        setFound(sso)
        setStep('sso')
        return true
      }
    }
    if (err.code === 'rate_limited') {
      waitFor(err)
      return true
    }
    if (err.code === 'captcha_failed') {
      say(captcha.value() ? ts.captcha.failed : ts.captcha.required)
      void captcha.refresh(address.toLowerCase())
      return true
    }
    return false
  }

  // The first step: a username goes to the password. An address goes to the single sign-on its domain routes to,
  // else to a mailed code where codes are on (unless it signed in with its password last on this device), else to the
  // password. One request: the code's begin answers the routing too.
  const identify = async (e: FormEvent) => {
    e.preventDefault()
    const id = username.trim()
    if (!id || finding || remaining > 0 || captcha.missing) return
    hold()
    setFound(null)
    setCodeInfo('')
    if (!id.includes('@')) {
      setError('')
      toPassword()
      return
    }
    setFinding(true)
    try {
      if (providers.emailCode && wayInFor(id) !== 'password') {
        try {
          await sendCode(id, !!providers.ssoEntry)
          return
        } catch (err) {
          if (refusedAddress(err, id)) return
          // Codes became unavailable since the page was read (the setting, mail): as without them.
          if (!(err instanceof ApiError && (err.code === 'email_code_off' || err.code === 'mail_not_configured')))
            throw err
        }
      }
      // Only where some domain routes to a single sign-on (the SSO entry is offered): about the domain alone.
      if (providers.ssoEntry) {
        const { sso } = await api.discover(id)
        if (sso) {
          setFound(sso)
          setStep('sso')
          return
        }
      }
      toPassword()
    } catch (err) {
      if (!refusedAddress(err, id)) setError(err instanceof ApiError ? err.message : t.login.failed)
    } finally {
      settle()
      setFinding(false)
    }
  }

  // From the single sign-on step of a domain that does not require it, the password step, or the page for someone
  // back whose last way in was a code: a code instead.
  const codeInstead = async (address = username.trim()) => {
    const id = address
    hold()
    setFinding(true)
    try {
      await sendCode(id)
      setFound(null)
    } catch (err) {
      if (!refusedAddress(err, id)) setError(err instanceof ApiError ? err.message : t.login.failed)
    } finally {
      settle()
      setFinding(false)
    }
  }

  const resend = async () => {
    const id = username.trim()
    holdCode()
    setCodeInfo('')
    try {
      await sendCode(id)
      setCodeInfo(ts.emailCode.resent)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'rate_limited') {
        const at = Date.now()
        setNow(at)
        setResendUntil(at + (err.retryAfter ?? 60) * 1000)
      } else if (!refusedAddress(err, id, setCodeError))
        setCodeError(err instanceof ApiError ? err.message : t.login.failed)
    }
    settleCode()
  }

  // The code: a session, or the sign-up of an address no account has.
  const finishCode = async (code: string) => {
    if (codeBusy) return
    setCodeBusy(true)
    holdCode()
    setCodeInfo('')
    try {
      const r = await api.emailCodeFinish({ email: username.trim(), code, ...(tenant ? { tenant } : {}) })
      if (r.signup) {
        setSignup(r.signup)
        setStep('signup')
        setCodeBusy(false)
        return
      }
      codeSignedIn(r)
    } catch (err) {
      setCodeBusy(false)
      if (err instanceof ApiError && err.code === 'passkey_required') {
        setCodeError('')
        setPasskeyOnly(true)
        setStep('password')
      } else if (err instanceof ApiError && err.code === 'local_login_refused') setCodeError(ts.login.localRefused)
      else if (err instanceof ApiError && err.code === 'rate_limited')
        setCodeError(ts.login.rateLimited(t.auth.wait(err.retryAfter ?? 60)))
      else if (!refusedAddress(err, username.trim(), setCodeError))
        setCodeError(err instanceof ApiError ? err.message : t.login.failed)
    }
  }

  // Signed in by a code (or the sign-up it opened): kept as this device's way in for the address.
  const codeSignedIn = (r: SignInAnswer) => {
    rememberAccount(r.user, { type: 'email' })
    rememberWayIn(username.trim(), 'email')
    applySignIn(qc, r)
    afterSignIn(r.user, r.restricted ? '/' : ret)
  }

  // Back to the first step, to give another address or username.
  const changeIdentifier = () => {
    setStep('identify')
    setFound(null)
    setPass('')
    setError('')
    setCodeError('')
    setCodeInfo('')
    setSignup(null)
    setRequested(null)
    setPasskeyOnly(false)
    // The captcha was the old address's (its failures): asked again for no address.
    askedFor.current = ''
    void captcha.refresh('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || remaining > 0) return
    setBusy(true)
    hold()
    setPasskeyOnly(false)
    const sent = captcha.value()
    try {
      const answer = await api.login({
        identifier: username.trim(),
        password: pass,
        ...(sent ? { captcha: sent } : {}),
        ...(tenant ? { tenant } : {}),
      })
      rememberAccount(answer.user, { type: 'password' })
      rememberWayIn(username.includes('@') ? username : answer.user.email, 'password')
      applySignIn(qc, answer)
      // An account the site's administrator disabled has one page, at the root: the one the app shows it.
      afterSignIn(answer.user, answer.restricted ? '/' : ret)
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === 'rate_limited') waitFor(err)
      else if (err instanceof ApiError && err.code === 'captcha_failed') {
        // A new challenge, and say whether the old one was missing or wrong.
        setError(sent ? ts.captcha.failed : ts.captcha.required)
        void captcha.refresh(username.trim().toLowerCase())
      } else if (err instanceof ApiError && err.code === 'local_login_refused') setError(ts.login.localRefused)
      else if (err instanceof ApiError && err.code === 'passkey_required') setPasskeyOnly(true)
      else setError(err instanceof ApiError ? err.message : t.login.failed)
      settle()
      setPass('')
    }
  }

  // A return to an organization's own host is followed by the page itself, once the session is known (HostReturn).
  const afterSignIn = (user: SignInAnswer['user'], to: string) => {
    if (!hostReturn(returnParam, user.tenants)) navigate(to, { replace: true })
  }
  const passkeyDone = (r: SignInAnswer & { return: string }) => {
    rememberAccount(r.user, { type: 'passkey' })
    applySignIn(qc, r)
    afterSignIn(r.user, r.restricted ? '/' : safeReturn(r.return))
  }

  if (redirecting) {
    return (
      <AuthLayout title={t.login.title} {...goingFrame(list[0])}>
        <GoingCancel
          onCancel={() => {
            going.cancel()
            toLocal()
          }}
        />
      </AuthLayout>
    )
  }
  if (going.to) {
    return (
      <AuthLayout title={t.login.title} {...goingFrame(going.to)}>
        <GoingCancel onCancel={going.cancel} />
      </AuthLayout>
    )
  }

  const waiting = remaining > 0
  // Also called with nothing as another try begins.
  const passkeyFailed = (m: string) => {
    if (!m) return hold()
    setError(m)
    setPasskeyOnly(false)
  }
  // On an organization's own host the server says no passkeys: they are the app host's, and the button goes there.
  const canPasskey = providers.passkey || tenantHost !== undefined
  const passkey = (tile: boolean) =>
    canPasskey && (
      <PasskeyButton username={username} ret={ret} tile={tile} onDone={passkeyDone} onError={passkeyFailed} />
    )
  // The way in through an organization's single sign-on, by its work address.
  const ssoTile = providers.ssoEntry && (
    <Link to={ret === '/' ? '/login/sso' : `/login/sso?return=${encodeURIComponent(ret)}`} className={TILE}>
      <Building2 aria-hidden="true" className={TILE_MARK} />
      <span className="min-w-0 truncate">{ts.login.ssoEntry}</span>
    </Link>
  )
  const hasTiles = showButtons || canPasskey || !!ssoTile
  const note = (p: { kind: Parameters<typeof providerStartUrl>[0]; slug: string; name: string }) =>
    setPendingMethod({ type: 'sso', kind: p.kind, slug: p.slug, name: p.name })
  const pick = (p: PublicProvider, e: MouseEvent, key: string) => {
    note(p)
    going.follow(e, key, p)
  }
  const sso = showButtons && <ProviderLinks providers={list} ret={ret} onPick={pick} pressed={going.pressed} />
  // The other ways in, under the address and the password, and behind a link on the code step.
  const otherWays = (
    <>
      <OrDivider label={ts.login.orSignInWith} />
      <TileGrid>
        {sso}
        {!passkeyOnly && passkey(true)}
        {ssoTile}
      </TileGrid>
    </>
  )
  const retry = () => {
    // One provider: go straight to it again. Otherwise the message is cleared and the person picks.
    if (list.length === 1 && showButtons) window.location.assign(providerStartUrl(list[0].kind, list[0].slug, ret))
    else {
      setError('')
      navigate(loginHref(ret, other), { replace: true })
    }
  }

  // The page for someone coming back after a session ended: why, who, and only the way they came in last.
  if (returning) {
    const m = returning.method
    const provider = m.type === 'sso' ? list.find((x) => x.kind === m.kind && x.slug === m.slug) : undefined
    return (
      <AuthLayout
        title={t.login.title}
        heading={ts.login.heading(t.appName)}
        tagline={ts.login.tagline}
        step="returning"
        depth={0}
      >
        {reason && <FormMessage tone="info">{ts.ended[reason]}</FormMessage>}
        <FormNotice focusRef={messageRef} attempt={attempt} stale={notice.stale}>
          {waiting ? ts.login.rateLimited(t.auth.wait(remaining)) : error}
        </FormNotice>
        <AccountCard account={returning} />
        {m.type === 'password' && (
          <>
            <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
              {/* For the browser's password manager: whose password this is. */}
              <input
                type="text"
                name="username"
                value={username}
                autoComplete="username"
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
              />
              <Field
                label={t.auth.password}
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                autoComplete="current-password"
                className="h-10"
                autoFocus
                required
              />
              <CaptchaField captcha={captcha} disabled={busy} />
              <Button type="submit" className="h-10" busy={busy} disabled={waiting || !pass || captcha.missing}>
                {busy ? t.login.submitting : t.login.submit}
              </Button>
            </form>
            {providers.forgot && (
              <Link to="/forgot" className={LINK}>
                {tm.links.forgot}
              </Link>
            )}
          </>
        )}
        {m.type === 'passkey' && (
          <PasskeyButton username={returning.username} ret={ret} onDone={passkeyDone} onError={passkeyFailed} />
        )}
        {m.type === 'email' && (
          <Button
            type="button"
            className="h-10"
            busy={finding}
            disabled={waiting}
            onClick={() => {
              setUsername(returning.email)
              setLeftReturning(true)
              setOpenedByClick(true)
              void codeInstead(returning.email)
            }}
          >
            {finding ? ts.emailCode.sending : ts.emailCode.sendTo(returning.email)}
          </Button>
        )}
        {m.type === 'sso' && provider && (
          <a
            href={providerStartUrl(provider.kind, provider.slug, ret, returning.email)}
            onClick={(e) => pick(provider, e, 'returning')}
            className={providerButtonClass(provider.icon)}
          >
            {going.pressed ? <Spinner /> : <ProviderIcon icon={provider.icon} color />}
            <span className="min-w-0 truncate">{ts.ended.continueWith(provider.name)}</span>
          </a>
        )}
        <button type="button" className={LINK} onClick={onOther}>
          {ts.ended.otherAccount}
        </button>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t.login.title}
      heading={ts.login.heading(t.appName)}
      tagline={ts.login.tagline}
      step={formOpen ? step : 'tiles'}
      depth={formOpen ? DEPTH[step] : 0}
    >
      {reason && <FormMessage tone="info">{ts.ended[reason]}</FormMessage>}
      <FormNotice focusRef={messageRef} attempt={attempt} stale={notice.stale}>
        {waiting ? ts.login.rateLimited(t.auth.wait(remaining)) : error}
      </FormNotice>
      <Reveal open={!!(ssoError && error && showButtons)} className="self-start">
        <Button type="button" variant="outline" className="h-10" onClick={retry}>
          {ts.login.ssoRetry}
        </Button>
      </Reveal>
      <Reveal open={passkeyOnly}>
        <div className="grid gap-2 rounded-md border bg-muted/40 p-3" role="status">
          <p className="text-sm font-medium">{ts.login.passkeyRequired}</p>
          <p className="text-xs text-muted-foreground">{ts.login.passkeyRequiredHelp}</p>
        </div>
      </Reveal>
      {mode === 'sso_first' && !formOpen && (
        <>
          <TileGrid>
            {sso}
            {passkey(true)}
            {ssoTile}
          </TileGrid>
          <button type="button" className={LINK} onClick={() => setOpenedByClick(true)}>
            {ts.login.usePassword}
          </button>
        </>
      )}
      {mode === 'sso_redirect' && !formOpen && (
        <>
          <TileGrid>
            {sso}
            {passkey(true)}
            {ssoTile}
          </TileGrid>
          <Link to={loginHref(ret, other, { local: '1' })} className={LINK}>
            {ts.login.usePassword}
          </Link>
        </>
      )}
      {formOpen && (
        <>
          <Reveal open={passkeyOnly && !!canPasskey}>{passkey(false)}</Reveal>
          {step === 'identify' && (
            <form className="flex flex-col gap-4" onSubmit={(e) => void identify(e)}>
              <Field
                label={ts.login.identifier}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username webauthn"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                className="h-10"
                autoFocus
                required
                data-carry="address"
                data-ghost-text=""
              />
              <CaptchaField captcha={captcha} disabled={finding} />
              <Button
                type="submit"
                data-carry="submit"
                className="h-10"
                busy={finding}
                disabled={waiting || !username.trim() || captcha.missing}
              >
                {finding ? ts.login.finding : ts.login.next}
              </Button>
            </form>
          )}
          {(step === 'sso' || step === 'password') && identifierFirst && (
            <IdentifierRow value={username.trim()} onChange={changeIdentifier} />
          )}
          {(step === 'sso' || step === 'password') && found && (
            <div className="grid gap-2">
              {found.enforced && <p className="text-sm text-muted-foreground">{ts.login.ssoRequired(found.name)}</p>}
              <a
                href={providerStartUrl(found.kind, found.slug, ret, username.trim())}
                onClick={(e) => {
                  note(found)
                  going.follow(e, 'found', { ...found, org: true })
                }}
                data-carry={step === 'sso' ? 'submit' : undefined}
                className={providerButtonClass(found.icon, step === 'sso' ? 'default' : 'outline')}
                ref={ssoLinkRef}
              >
                {going.pressed === 'found' ? <Spinner /> : <ProviderIcon icon={found.icon} color />}
                <span className="min-w-0 truncate">{ts.ended.continueWith(found.name)}</span>
              </a>
            </div>
          )}
          {step === 'sso' && found && !found.enforced && providers.emailCode && (
            // A domain that routes to its single sign-on without requiring it: a mailed code is a way in too.
            <button type="button" className={LINK} onClick={() => void codeInstead()} disabled={finding}>
              {finding ? ts.emailCode.sending : ts.emailCode.useCode}
            </button>
          )}
          {step === 'sso' && (
            // The administrators' way in while the identity provider fails; the server refuses everyone else.
            <button type="button" className={LINK} onClick={toPassword}>
              {ts.login.usePassword}
            </button>
          )}
          {step === 'code' && (
            <EmailCodeStep
              address={username.trim()}
              onSubmit={(c) => void finishCode(c)}
              onOther={changeIdentifier}
              onResend={() => void resend()}
              resendIn={resendIn}
              onPassword={providers.local ? toPassword : undefined}
              busy={codeBusy}
              error={codeNotice.text}
              attempt={codeNotice.attempt}
              stale={codeNotice.stale}
              info={codeInfo}
              captcha={<CaptchaField captcha={captcha} disabled={codeBusy} />}
              captchaMissing={captcha.missing}
              others={hasTiles ? otherWays : undefined}
            />
          )}
          {step === 'signup' && signup && (
            <SignupStep
              signup={signup}
              onDone={(r) => {
                applySignIn(qc, r)
                afterSignIn(r.user, ret)
              }}
              onRequested={(s) => {
                setRequested(s)
                setStep('requested')
              }}
              onExpired={(m) => {
                changeIdentifier()
                setError(m)
              }}
            />
          )}
          {step === 'requested' && requested && (
            <>
              <FormMessage tone="info">{tm.waiting.pending(requested.tenant.name)}</FormMessage>
              <button type="button" className={`${LINK} self-center`} onClick={changeIdentifier}>
                {ts.ended.backToSignIn}
              </button>
            </>
          )}
          {step === 'password' && found && !found.enforced && <OrDivider />}
          {step === 'password' && (
            <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
              {identifierFirst ? (
                // For the browser's password manager: whose password this is.
                <input
                  type="text"
                  name="username"
                  value={username}
                  autoComplete="username"
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                />
              ) : (
                <Field
                  label={ts.login.identifier}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onBlur={usernameLeft}
                  autoComplete="username webauthn"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-10"
                  autoFocus
                  required
                />
              )}
              <Field
                label={t.auth.password}
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                autoComplete="current-password"
                className="h-10"
                autoFocus={identifierFirst}
                required
              />
              <CaptchaField captcha={captcha} disabled={busy} />
              <Button
                type="submit"
                data-carry="submit"
                className="h-10"
                busy={busy}
                disabled={waiting || !username || !pass || captcha.missing}
              >
                {busy ? t.login.submitting : t.login.submit}
              </Button>
            </form>
          )}
          {step === 'password' && providers.forgot && (
            <Link to="/forgot" className={LINK}>
              {tm.links.forgot}
            </Link>
          )}
          {step === 'password' &&
            identifierFirst &&
            providers.emailCode &&
            username.includes('@') &&
            !found?.enforced &&
            !passkeyOnly && (
              // An address that signed in with its password last on this device comes here first: a code is a click away.
              <button type="button" className={LINK} onClick={() => void codeInstead()} disabled={finding}>
                {finding ? ts.emailCode.sending : ts.emailCode.useCode}
              </button>
            )}
          {(step === 'identify' || step === 'password') &&
            hasTiles &&
            !(passkeyOnly && !showButtons && !ssoTile) &&
            otherWays}
          {(step === 'identify' || step === 'password') && (providers.register || providers.orgCreation) && (
            <div className="grid justify-items-center text-center text-sm">
              {providers.register && (
                <p className="inline-flex flex-wrap items-center justify-center gap-x-1.5 text-muted-foreground">
                  {ts.login.noAccount}
                  <Link
                    to="/register"
                    className="inline-flex min-h-11 items-center text-brand underline underline-offset-4 pb-press active:opacity-60"
                  >
                    {tm.links.register}
                  </Link>
                </p>
              )}
              {providers.orgCreation && (
                <Link to="/register?org=1" className={`${LINK} self-center`}>
                  {tm.links.createOrg}
                </Link>
              )}
            </div>
          )}
          <TermsNote tenant={tenant} />
        </>
      )}
    </AuthLayout>
  )
}

// The sign-up a right code opened for an address no account has: an optional name and username, and the terms when
// the site has them (docs/api.md, "POST /api/auth/email/signup").
function SignupStep({
  signup,
  onDone,
  onRequested,
  onExpired,
}: {
  signup: EmailCodeSignup
  onDone: (r: SignInAnswer) => void
  onRequested: (s: JoinStatus) => void
  onExpired: (message: string) => void
}) {
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [accept, setAccept] = useState(false)
  const [busy, setBusy] = useState(false)
  const notice = useNotice()
  const setError = notice.say
  const [usernameError, setUsernameError] = useState('')
  const needsTerms = !!(signup.termsUrl || signup.privacyUrl)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (needsTerms && !accept) {
      setError(tm.register.termsRequired)
      return
    }
    setBusy(true)
    notice.hold()
    setUsernameError('')
    try {
      const r = await api.emailSignup({
        ticket: signup.ticket,
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(needsTerms ? { acceptTerms: accept } : {}),
        lang,
      })
      if (r.request) onRequested(r.request)
      else onDone(r)
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === 'exists') setUsernameError(tm.register.taken)
      else if (err instanceof ApiError && err.code === 'signup_expired') onExpired(err.message)
      else setError(err instanceof ApiError ? err.message : t.login.failed)
      notice.settle()
    }
  }
  const s = ts.emailSignup
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} data-slot="email-signup-step">
      <h2 className="text-base font-semibold">{s.title}</h2>
      <p className="text-sm text-muted-foreground">
        {s.intro(signup.email)}
        {signup.org && ` ${s.joins(signup.org)}`}
      </p>
      <FormNotice attempt={notice.attempt} stale={notice.stale}>
        {notice.text}
      </FormNotice>
      <Field
        label={s.name}
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoComplete="name"
        className="h-10"
        autoFocus
      />
      <Field
        label={s.username}
        help={s.usernameHelp}
        error={usernameError}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="h-10"
      />
      {needsTerms && (
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0"
            checked={accept}
            onChange={(e) => setAccept(e.target.checked)}
          />
          <span>
            {tm.register.accept}{' '}
            {signup.termsUrl && (
              <a href={signup.termsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                {tm.register.terms}
              </a>
            )}
            {signup.termsUrl && signup.privacyUrl && ` ${tm.register.and} `}
            {signup.privacyUrl && (
              <a href={signup.privacyUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                {tm.register.privacy}
              </a>
            )}
          </span>
        </label>
      )}
      <Button type="submit" data-carry="submit" className="h-10" busy={busy}>
        {busy ? s.submitting : s.submit}
      </Button>
    </form>
  )
}

// The address or username of the first step, with the way back to change it. As high as the fields under it (40px, 44px
// on touch), with the words where they stand in the field, whose place it takes: the link takes no height of its own,
// only a larger area to tap.
function IdentifierRow({ value, onChange }: { value: string; onChange: () => void }) {
  return (
    <div
      data-slot="identifier-row"
      data-carry="address"
      className="flex h-10 min-w-0 items-center justify-between gap-3 rounded-lg border bg-muted/40 pr-3 pl-2.5 pointer-coarse:h-11"
    >
      <span className="min-w-0 truncate text-sm pointer-coarse:text-base" title={value}>
        {value}
      </span>
      <button
        type="button"
        className="shrink-0 pb-fade text-sm text-brand underline underline-offset-4 touch-hit pb-press active:opacity-60"
        onClick={onChange}
        aria-label={`${ts.login.change}: ${value}`}
      >
        {ts.login.change}
      </button>
    </div>
  )
}

// "By continuing, you agree to the Terms of Service and the Privacy Policy", with the links the site has set (they come
// with the registration answer). Nothing is shown when the site has set none, or while the answer is not there.
function TermsNote({ tenant }: { tenant?: string }) {
  const info = useQuery({
    queryKey: ['register', tenant ?? ''],
    queryFn: ({ signal }) => api.registerInfo(tenant, signal),
    retry: false,
  })
  const terms = info.data?.termsUrl ?? ''
  const privacy = info.data?.privacyUrl ?? ''
  const n = ts.login.termsNote
  const link = (href: string, label: string) => (
    <>
      {n.open}
      <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
        {label}
      </a>
      {n.close}
    </>
  )
  return (
    <Reveal open={!!(terms || privacy)}>
      <p className="text-center text-xs text-balance text-muted-foreground" data-slot="auth-terms">
        {n.lead}
        {terms && link(terms, n.terms)}
        {terms && privacy && n.and}
        {privacy && link(privacy, n.privacy)}
        {n.end}
      </p>
    </Reveal>
  )
}
