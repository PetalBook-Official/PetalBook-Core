import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { ForgotPage, RegisterPage } from './mailChunks'
import { Mail, RectangleEllipsis } from 'lucide-react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, providerStartUrl, signedInMark, watchSignedIn } from '@/api/client'
import { applyOtherPerson, applySignIn, keys, useAuthProviders, useSession } from '@/api/hooks'
import type {
  AuthProviders,
  DiscoveredSSO,
  EmailCodeSignup,
  EndedReason,
  JoinStatus,
  PublicProvider,
  SessionInfo,
  SignInAnswer,
} from '@/api/types'
import { AccountCard } from '@/components/auth/AccountCard'
import { EmailCodeStep } from '@/components/auth/EmailCodeStep'
import { Agreement } from '@/components/auth/Agreement'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { AuthLayout, OrDivider } from '@/components/auth/AuthLayout'
import { useSharedWaiting } from '@/components/auth/useSharedWaiting'
import { CaptchaField, useCaptcha } from '@/components/auth/Captcha'
import { Field, FormMessage, FormNotice } from '@/components/auth/Field'
import { goingFrame, useGoing } from '@/components/auth/going'
import { GoingCancel } from '@/components/auth/GoingTo'
import { signInFailure } from '@/components/auth/signInFailure'
import { PasskeyButton } from '@/components/auth/PasskeyButton'
import {
  ProviderLinks,
  QUIET,
  SSO_BUTTON,
  TILE,
  TILE_MARK,
  TILE_TEXT,
  TileGrid,
  TileSpinner,
  WaysIn,
  providerButtonClass,
} from '@/components/auth/ProviderButtons'
import { WaysReveal } from '@/components/auth/WaysReveal'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { ssoName } from '@/components/auth/ssoName'
import { ErrorState, Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { useNotice } from '@/lib/useNotice'
import { safeReturn } from '@/lib/auth'
import { waysBeforeAnswer } from '@/lib/beforeAnswer'
import { hostReturn, useTenantHost } from '@/lib/orgHost'
import { HostReturn } from './hostReturn'
import { DeviceLink, DeviceStep, EntryAway, useDeviceStep } from './DeviceEntry'
import { openDevicePages, unanswered, useDevicePlace, type DevicePlace } from '@/components/auth/useDevicePlace'
import { te } from '@/i18n/entry'
import {
  backWasShown,
  cameBack,
  clearPendingMethod,
  lastAccount,
  pageOf,
  pendingPage,
  pendingRoute,
  rememberAccount,
  rememberWayIn,
  setPendingMethod,
  wayInFor,
  type LastAccount,
  type LastMethod,
} from '@/lib/lastAccount'
import { lang, t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { tsi } from '@/i18n/sharedIn'
import { tm } from '@/i18n/mail'
import { canUsePasskeys, nativeOf } from '@/lib/shell'
import { useAuthTenant } from './authTenant'

// The sentence for a `?sso_error=` code.
export const ssoErrorMessage = (code: string | null): string => (code ? signInFailure(code) : '')

// A text link or button of this page: 40px high at least, for a finger on a phone or tablet.
const LINK =
  'inline-flex min-h-11 items-center self-start text-sm text-brand underline underline-offset-4 pb-press active:opacity-60'

// The sign-in page's own address with `return`, `other=1` while the person chose another account, and the organization
// it is open for (`tenant`, when the address names it).
function loginHref(ret: string, other: boolean, tenant?: string | null, extra?: Record<string, string>): string {
  const q = new URLSearchParams()
  if (ret !== '/') q.set('return', ret)
  if (other) q.set('other', '1')
  if (tenant) q.set('tenant', tenant)
  for (const [k, v] of Object.entries(extra ?? {})) q.set(k, v)
  const s = q.toString()
  return s ? `/login?${s}` : '/login'
}

// Whether the person's last way of signing in can still be used here.
function usable(m: LastMethod, p: AuthProviders): boolean {
  if (m.type === 'password') return p.local
  if (m.type === 'passkey') return p.passkey && canUsePasskeys()
  if (m.type === 'email') return !!p.emailCode
  return p.sso && p.providers.some((x) => x.kind === m.kind && x.slug === m.slug)
}

// Before leaving for an organization's single sign-on: what the page needs when the browser comes back.
const noteRoute = (sso: DiscoveredSSO, address: string, page: URLSearchParams) =>
  setPendingMethod({ type: 'sso', kind: sso.kind, slug: sso.slug, name: sso.name }, pageOf(page), { address, sso })

// How deep each step of the page is: the card moves on to a deeper one and back to a shallower one.
const DEPTH = { identify: 0, password: 1, code: 1, sso: 1, signup: 2, requested: 3 } as const

// The pages a person goes on to from here are read ahead once this one is at rest, so going there shows no wait.
function useReadAhead() {
  useEffect(() => {
    // Each page on its own: that the file has arrived does not make a page ready to draw.
    const read = () => [RegisterPage, ForgotPage].forEach((page) => page.ahead())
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
  // `?tenant={slug}`, or the organization whose host this is: the page of one organization, with its providers, mode and
  // captcha.
  const tenant = useAuthTenant()
  // The ways in as they are known without an answer (lib/beforeAnswer). With them the form is there before the session
  // is, and while the server cannot be reached, for somebody who is signed in nowhere here. (On an organization's own
  // host the session says its name, which stands above the form: it is waited for.)
  const before = waysBeforeAnswer(tenant, session.data?.host?.slug, session.data === undefined && tenant === undefined)
  const early =
    !!before &&
    !before.hosted &&
    session.data === undefined &&
    (session.error === null || unanswered(session.error)) &&
    (before.fromPage || (!signedInMark() && !lastAccount()))
  const needsProviders = session.data?.mode === 'accounts' && !session.data.setup && !signedIn
  const providers = useAuthProviders(needsProviders || early, tenant)
  // A refusal is said as it is; only a silent server leaves what was known.
  const known = providers.error === null || unanswered(providers.error) ? before : null
  const answer = providers.data ?? known?.answer
  // An app with nobody signed in offers the pages of this device also while the server cannot be reached. What was
  // tried once stays on the page while it is asked again, until the form can take its place.
  const place = useDevicePlace()
  const lost = (q: { data: unknown; error: unknown; errorUpdateCount: number }) =>
    q.data === undefined && q.errorUpdateCount > 0 && (q.error === null || unanswered(q.error))
  const local = place.nobody ? place.local : undefined
  if (local && !early && lost(session)) return <EntryAway local={local} onRetry={() => session.refetch()} />
  if (local && needsProviders && !known && lost(providers))
    return <EntryAway local={local} onRetry={() => providers.refetch()} />

  if (!early) {
    if (session.isPending) return <AuthFallback />
    // Which page a failure gets is not known before the shell has answered.
    if (place.nobody && place.pending && (session.isError || providers.isError)) return <AuthFallback />
    if (session.isError)
      return (
        <ErrorState
          place="screen"
          message={session.error.message}
          onRetry={() => void session.refetch()}
          error={session.error}
          elsewhere={<OpenDevicePages place={place} />}
        />
      )
  }
  const s = session.data
  // Nothing to sign in to, or already signed in, or nobody exists yet.
  if (s?.mode === 'single') return <Navigate to="/" replace />
  if (s?.setup) return <Navigate to="/setup" replace />
  if (s?.user) {
    // A sign-in that began on an organization's own host comes back here with its address: the session goes there.
    const back = hostReturn(params.get('return'), s.user.tenants)
    if (back) return <HostReturn back={back} />
    // A restricted session (an account the site's administrator disabled) has one page, at the root.
    return <Navigate to={s.restricted ? '/' : ret} replace />
  }
  // A failed single sign-on comes back without what this page's address said: it is put back, so that the next try goes
  // where the person was going.
  const forgotten = params.get('sso_error') ? Object.entries(pendingPage()).filter(([k]) => !params.has(k)) : []
  if (forgotten.length > 0) {
    const q = new URLSearchParams(params)
    for (const [k, v] of forgotten) q.set(k, v)
    return <Navigate to={{ pathname: '/login', search: q.toString() }} replace />
  }
  const reason = other ? null : (s?.endedReason ?? null)
  // A disabled account is told so, and nothing about it is offered: no name, no form.
  if (reason === 'disabled') return <DisabledNotice ret={ret} tenant={params.get('tenant')} />
  if (!answer && providers.isPending) return <AuthFallback />
  if (!answer || (providers.isError && !known))
    return (
      <ErrorState
        place="screen"
        message={t.fmt.labeled(ts.login.loadFailed, providers.error?.message ?? '')}
        onRetry={() => void providers.refetch()}
        error={providers.error}
        elsewhere={<OpenDevicePages place={place} />}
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
      providers={answer}
      told={!!s && (providers.data !== undefined || !!known?.fromPage)}
      ssoError={params.get('sso_error')}
      local={params.get('local') === '1'}
      tenant={tenant}
    />
  )
}

// The account of a person whose account was switched off: the message and the way back, nothing else.
function DisabledNotice({ ret, tenant }: { ret: string; tenant: string | null }) {
  const local = useDevicePlace().local
  const device = useDeviceStep(local)
  const messageRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => messageRef.current?.focus(), [])
  if (device.open && local)
    return (
      <AuthLayout title={te.heading} intro={te.body} step="device" depth={1}>
        <DeviceStep local={local} onBack={device.back} />
      </AuthLayout>
    )
  return (
    <AuthLayout
      title={t.login.title}
      step="disabled"
      depth={0}
      foot={<DeviceLink local={local} onShow={device.show} />}
    >
      <FormMessage focusRef={messageRef}>{ts.ended.disabled}</FormMessage>
      <Link to={loginHref(ret, true, tenant)} className={LINK}>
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
  told,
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
  // The server has said who is here and how they sign in. Only then does the page send anybody anywhere by itself.
  told: boolean
  ssoError: string | null
  local: boolean
  // The organization the page is opened for (`?tenant=`), if any.
  tenant?: string
}) {
  const qc = useQueryClient()
  const devicePlace = useDevicePlace().local
  const device = useDeviceStep(devicePlace)
  const tenantHost = useTenantHost()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const returnParam = params.get('return')
  const tenantParam = params.get('tenant')
  const list = providers.providers
  // The person the page speaks to, if their last way of signing in still works here; until they asked for a code (the
  // code step is the ordinary page's).
  const [leftReturning, setLeftReturning] = useState(false)
  const shared = useSharedWaiting()
  // Back from an organization's single sign-on, after a failure or with the browser's Back: its step again, for the
  // address that led there. A new visit is the first step.
  const [back] = useState(() => {
    const route = pendingRoute()
    return (ssoError || cameBack()) && (providers.identifierFirst || providers.ssoEntry) ? route : null
  })
  useEffect(() => {
    if (back) backWasShown()
  }, [back])
  const returning = account && !back && !leftReturning && usable(account.method, providers) ? account : null
  // With no enabled provider the page is the form alone, whatever else the answer says.
  const mode = list.length === 0 ? 'local_only' : providers.loginMode
  const showButtons = list.length > 0 && providers.sso && mode !== 'local_only'
  // A page that sends people on to the provider never does it for someone who asked for the form, or who just came back from a failure.
  const redirecting = told && mode === 'sso_redirect' && list.length === 1 && !local && !ssoError && !returning && !back
  const toLocal = useCallback(
    () => void navigate(loginHref(ret, other, tenantParam, { local: '1' }), { replace: true }),
    [navigate, ret, other, tenantParam],
  )
  // On the way to a provider. A page that sent the person on by itself shows its form when they come back to it.
  const said = useRef<(m: string) => void>(() => undefined)
  const going = useGoing(redirecting ? toLocal : undefined, (m) => said.current(m))
  useReadAhead()
  // `sso_first` folds the form behind a link; `sso_redirect` has it only on `?local=1`.
  const formByDefault = mode === 'dual' || mode === 'local_only' || (mode === 'sso_redirect' && local) || local
  // Derived, not stored: the same form stays mounted when `?local=1` is added to the address.
  const [openedByClick, setOpenedByClick] = useState(!!back)
  const formOpen = formByDefault || openedByClick

  const goOn = useEffectEvent(() => {
    const [p] = list
    setPendingMethod({ type: 'sso', kind: p.kind, slug: p.slug, name: p.name }, pageOf(params))
    going.go(p, { provider: p.slug, ...nativeOf(p) }, providerStartUrl(p.kind, p.slug, ret))
  })
  useEffect(() => {
    if (redirecting) goOn()
  }, [redirecting])

  const [username, setUsername] = useState(back?.address ?? returning?.username ?? '')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  // What the page says; while another try is on its way the last message stays, dimmed (`hold`), until the answer.
  const notice = useNotice(ssoErrorMessage(ssoError))
  const { text: error, attempt, say: setError, hold, settle } = notice
  useEffect(() => void (said.current = setError))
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
  // code where codes are on, else the password. Where a domain is routed the page always asks this way: Continue is
  // the way to the organization.
  const identifierFirst = !!(providers.identifierFirst || providers.ssoEntry)
  // (Null: the first step, which an answer that comes after the form may still change.)
  const [moved, setStep] = useState<'identify' | 'sso' | 'code' | 'signup' | 'requested' | 'password' | null>(
    back ? 'sso' : null,
  )
  const step = moved ?? (identifierFirst ? 'identify' : 'password')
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
  const [found, setFound] = useState<DiscoveredSSO | null>(back?.sso ?? null)
  const [finding, setFinding] = useState(false)
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  // Signed in from another tab: with nothing typed here and nothing under way, the session is taken up, and the page
  // goes where it goes for someone signed in. A look that is out when something begins is called off.
  const idle =
    !pass &&
    !busy &&
    !codeBusy &&
    !finding &&
    !passkeyBusy &&
    (step === 'identify' || step === 'sso' || step === 'password') &&
    !redirecting &&
    !going.to &&
    !going.pressed &&
    !other
  useEffect(() => {
    if (!idle) return
    return watchSignedIn((s) => {
      if (!qc.getQueryData<SessionInfo>(keys.session)?.user) applyOtherPerson(qc, s)
    })
  }, [idle, qc])
  // The main button of the SSO step takes focus, as a field would; also when the way there was canceled.
  const ssoLinkRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (step === 'sso' && !going.to) ssoLinkRef.current?.focus()
  }, [step, going.to])
  // Someone who is back is asked about by name from the start. Otherwise the captcha is asked for no name up front, so
  // a site whose rule is "always" shows it with the first field; one asked for by a name's failures comes with the
  // refusal.
  const captcha = useCaptcha('login', {
    auto: formOpen && !redirecting && !returningPassword,
    tenant,
  })
  const resendIn = Math.max(0, Math.ceil((resendUntil - now) / 1000))
  // The SSO step: whether the other ways in are open, and whether a mailed code needs a captcha first. The field stays
  // once it was needed, also when it is filled in.
  const [showWays, setShowWays] = useState(false)
  const [codeCaptcha, setCodeCaptcha] = useState(false)
  if (step === 'sso' && captcha.missing && !codeCaptcha) setCodeCaptcha(true)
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
    captcha.askFor(name)
  }

  // A refusal to wait: the countdown and the message.
  const waitFor = (err: ApiError) => {
    const wait = err.retryAfter ?? 60
    const at = Date.now()
    setNow(at)
    setUntil(at + wait * 1000)
    setError(ts.login.rateLimited)
  }

  const toPassword = () => {
    // What was said of the single sign-on is not about the password.
    setError('')
    setStep('password')
    usernameLeft()
  }

  // The step of an organization's single sign-on. One that requires it is gone to at once: the step is what is there
  // after Cancel, or when the person comes back.
  const toSso = (sso: DiscoveredSSO, address: string) => {
    setFound(sso)
    setCodeCaptcha(false)
    setShowWays(false)
    setStep('sso')
    if (!sso.enforced) return
    setError('')
    noteRoute(sso, address, params)
    going.go(
      { ...sso, name: ssoName(sso) || sso.name, org: true },
      { provider: sso.slug, address },
      providerStartUrl(sso.kind, sso.slug, ret, address),
    )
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
    if (r.sso) return toSso(r.sso, address)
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
        toSso(sso, address)
        return true
      }
    }
    if (err.code === 'rate_limited') {
      waitFor(err)
      return true
    }
    if (err.code === 'captcha_failed') {
      say(captcha.value() ? ts.captcha.failed : ts.captcha.required)
      void captcha.refresh(address.toLowerCase(), true)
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
      // Only where some domain routes to a single sign-on: about the domain alone.
      if (providers.ssoEntry) {
        const { sso } = await api.discover(id)
        if (sso) return toSso(sso, id)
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
      else if (err instanceof ApiError && err.code === 'rate_limited') setCodeError(ts.login.rateLimited)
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
    clearPendingMethod()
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
    captcha.askFor('')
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
        void captcha.refresh(username.trim().toLowerCase(), true)
      } else if (err instanceof ApiError && err.code === 'local_login_refused') {
        // Said only now that the password was right; and back to the organization's own button.
        setError(found ? ts.login.passwordRefused : ts.login.localRefused)
        if (found) setStep('sso')
      } else if (err instanceof ApiError && err.code === 'passkey_required') setPasskeyOnly(true)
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
  // Also called with nothing as another try begins. An account that needs a passkey still does after one that failed.
  const passkeyFailed = (m: string) => (m ? setError(m) : hold())
  // On an organization's own host the server says no passkeys: they are the app host's, and the button goes there.
  const canPasskey = canUsePasskeys() && (providers.passkey || tenantHost !== undefined)
  const passkey = (tile: boolean) =>
    canPasskey && (
      <PasskeyButton
        username={username}
        ret={ret}
        tile={tile}
        onDone={passkeyDone}
        onError={passkeyFailed}
        onBusy={setPasskeyBusy}
      />
    )
  const note = (p: { kind: Parameters<typeof providerStartUrl>[0]; slug: string; name: string }) =>
    setPendingMethod({ type: 'sso', kind: p.kind, slug: p.slug, name: p.name }, pageOf(params))
  const pick = (p: PublicProvider, e: MouseEvent, key: string, address?: string) => {
    note(p)
    going.follow(e, key, p, { provider: p.slug, ...(address ? { address } : {}), ...nativeOf(p) })
  }
  // Once an organization is known by the address, its own single sign-on is not in the list a second time.
  const others = showButtons ? list.filter((p) => !(found && p.kind === found.kind && p.slug === found.slug)) : []
  const sso = others.length > 0 && <ProviderLinks providers={others} ret={ret} onPick={pick} pressed={going.pressed} />
  // Why the step of an organization that requires its single sign-on is there at all, unless a message says more.
  const ssoWhy = step === 'sso' && !!found?.enforced && !error && !waiting
  // The link to the organization's single sign-on: the main button of its step, a row under the password.
  const ssoLink = (row: boolean) =>
    found && (
      <a
        href={providerStartUrl(found.kind, found.slug, ret, username.trim())}
        onClick={(e) => {
          noteRoute(found, username.trim(), params)
          going.follow(
            e,
            'found',
            { ...found, name: ssoName(found) || found.name, org: true },
            { provider: found.slug, address: username.trim() },
          )
        }}
        className={row ? TILE : SSO_BUTTON}
        {...(row
          ? {}
          : { ref: ssoLinkRef, 'data-carry': 'submit', 'aria-describedby': ssoWhy ? 'sso-not-done' : undefined })}
      >
        {going.pressed === 'found' ? (
          row ? (
            <TileSpinner />
          ) : (
            <Spinner />
          )
        ) : (
          <ProviderIcon icon={found.icon} plain={!row} className={row ? TILE_MARK : 'size-4'} />
        )}
        <span className="min-w-0 text-center wrap-anywhere">{ts.login.ssoSignIn(ssoName(found))}</span>
      </a>
    )
  // An organization that requires its single sign-on is entered with nothing else, so the other ways are not offered. A
  // password still signs in to the account (only the site's own ssoOnly refuses it): the organization asks when entered.
  const optional = !found?.enforced
  const rows = (
    <>
      {step === 'sso' && optional && providers.emailCode && (
        <button
          type="button"
          className={TILE}
          onClick={() => void codeInstead()}
          disabled={finding || waiting || (codeCaptcha && captcha.missing)}
        >
          {finding ? <TileSpinner /> : <Mail aria-hidden="true" className={TILE_MARK} />}
          <span className={TILE_TEXT}>{finding ? ts.emailCode.sending : ts.login.codeSignIn}</span>
        </button>
      )}
      {step === 'sso' && optional && (
        <button type="button" className={TILE} onClick={toPassword}>
          <RectangleEllipsis aria-hidden="true" className={TILE_MARK} />
          <span className={TILE_TEXT}>{ts.login.passwordSignIn}</span>
        </button>
      )}
      {optional && sso}
      {optional && !passkeyOnly && passkey(true)}
    </>
  )
  // An address that signed in with its password last on this device comes to the password first: a code is a click away.
  const codeOffered =
    identifierFirst && providers.emailCode && username.includes('@') && !found?.enforced && !passkeyOnly
  const hasRows = (step === 'password' && !!found) || (optional && (!!sso || (canPasskey && !passkeyOnly)))
  // The same in short, where they are listed at once.
  const ways = (lead?: ReactNode) => (
    <WaysIn
      lead={lead}
      providers={others}
      passkey={!passkeyOnly && passkey(true)}
      ret={ret}
      onPick={pick}
      pressed={going.pressed}
    />
  )
  // The other ways in, under the address and the password, and behind a button on the code step.
  const otherWays = (
    <>
      <OrDivider label={ts.login.orSignInWith} />
      {step === 'code' ? (
        <TileGrid>{rows}</TileGrid>
      ) : optional ? (
        ways(step === 'password' && ssoLink(true))
      ) : (
        <TileGrid>{ssoLink(true)}</TileGrid>
      )}
    </>
  )
  // What opens the folded form: where a domain is routed it is also the way to an organization's single sign-on.
  const openForm = providers.ssoEntry ? ts.login.useAddress : ts.login.usePassword
  const retry = () => {
    // One provider: go straight to it again. Otherwise the message is cleared and the person picks.
    if (list.length === 1 && showButtons) {
      note(list[0])
      const way = { provider: list[0].slug, ...nativeOf(list[0]) }
      going.go(list[0], way, providerStartUrl(list[0].kind, list[0].slug, ret))
    } else {
      setError('')
      navigate(loginHref(ret, other, tenantParam), { replace: true })
    }
  }

  // The page after the small link, one step deeper in the same frame; what was typed stays for the way back.
  if (device.open && devicePlace) {
    return (
      <AuthLayout title={te.heading} intro={te.body} tagline={ts.login.tagline} step="device" depth={1}>
        <DeviceStep local={devicePlace} onBack={device.back} />
      </AuthLayout>
    )
  }
  // The small link stands on the first step only.
  const first = !formOpen || step === 'identify' || (step === 'password' && !identifierFirst)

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
        foot={<DeviceLink local={devicePlace} onShow={device.show} />}
      >
        {reason && <FormMessage tone="info">{ts.ended[reason]}</FormMessage>}
        {shared && <FormMessage tone="info">{tsi.signIn}</FormMessage>}
        <FormNotice focusRef={messageRef} attempt={attempt} stale={notice.stale}>
          {waiting ? ts.login.rateLimited : error}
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
              <Button type="submit" className="min-h-10" busy={busy} disabled={waiting || !pass || captcha.missing}>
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
          <PasskeyButton
            username={returning.username}
            ret={ret}
            onDone={passkeyDone}
            onError={passkeyFailed}
            onBusy={setPasskeyBusy}
          />
        )}
        {m.type === 'email' && (
          <Button
            type="button"
            className="min-h-10"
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
            onClick={(e) => pick(provider, e, 'returning', returning.email)}
            className={providerButtonClass(provider.icon)}
          >
            {going.pressed ? <Spinner /> : <ProviderIcon icon={provider.icon} />}
            <span className={TILE_TEXT}>{ts.ended.continueWith(provider.name)}</span>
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
      foot={<DeviceLink local={first ? devicePlace : undefined} onShow={device.show} />}
    >
      {reason && <FormMessage tone="info">{ts.ended[reason]}</FormMessage>}
      {shared && <FormMessage tone="info">{tsi.signIn}</FormMessage>}
      <FormNotice focusRef={messageRef} attempt={attempt} stale={notice.stale}>
        {waiting ? ts.login.rateLimited : error}
      </FormNotice>
      {/* For the site's own providers: an organization's single sign-on has its button on its step. */}
      <Reveal open={!!(ssoError && error && showButtons && !back && !found)} className="self-start">
        <Button type="button" variant="outline" className="min-h-10" onClick={retry}>
          {ts.login.ssoRetry}
        </Button>
      </Reveal>
      <Reveal open={passkeyOnly}>
        <div className="grid gap-2 rounded-md border bg-muted/40 p-3" role="status">
          <p className="text-sm font-medium">{ts.login.passkeyRequired}</p>
          <p className="text-xs text-muted-foreground">
            {canUsePasskeys() ? ts.login.passkeyRequiredHelp : ts.login.passkeyRequiredInApp}
          </p>
          {!canUsePasskeys() && !!(sso || found) && (
            <p className="text-xs text-muted-foreground">{ts.login.passkeyRequiredOtherInApp}</p>
          )}
        </div>
      </Reveal>
      {mode === 'sso_first' && !formOpen && (
        <>
          {ways()}
          <button type="button" className={LINK} onClick={() => setOpenedByClick(true)}>
            {openForm}
          </button>
        </>
      )}
      {mode === 'sso_redirect' && !formOpen && (
        <>
          {ways()}
          <Link to={loginHref(ret, other, tenantParam, { local: '1' })} className={LINK}>
            {openForm}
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
              />
              <CaptchaField captcha={captcha} disabled={finding} />
              <Button
                type="submit"
                data-carry="submit"
                className="min-h-10"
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
          {ssoWhy && (
            <p id="sso-not-done" className="text-sm text-muted-foreground">
              {ts.login.ssoNotDone}
            </p>
          )}
          {step === 'sso' && ssoLink(false)}
          {step === 'sso' && optional && (
            // The organization is known: its single sign-on is the answer, and the rest is for someone who needs it.
            <div>
              <button
                type="button"
                className={`${QUIET} w-full`}
                aria-expanded={showWays}
                onClick={() => setShowWays(!showWays)}
              >
                {ts.login.moreWays}
              </button>
              <WaysReveal open={showWays} className="grid gap-4 pt-2">
                {codeCaptcha && providers.emailCode && <CaptchaField captcha={captcha} disabled={finding} />}
                <TileGrid>{rows}</TileGrid>
              </WaysReveal>
            </div>
          )}
          {step === 'sso' && found?.enforced && (
            // The way to the person's own account, and for an emergency account the first step while the identity
            // provider fails. Where the site refuses passwords, whose still works is said only once one was sent:
            // anyone could learn from an address which accounts are the administrators'.
            <button type="button" className={`${QUIET} self-center`} onClick={toPassword}>
              {ts.login.passwordSignIn}
            </button>
          )}
          {step === 'code' && (
            <EmailCodeStep
              address={username.trim()}
              onSubmit={(c) => void finishCode(c)}
              onOther={changeIdentifier}
              onResend={() => void resend()}
              resendIn={resendIn}
              onPassword={toPassword}
              busy={codeBusy}
              error={codeNotice.text}
              attempt={codeNotice.attempt}
              stale={codeNotice.stale}
              info={codeInfo}
              captcha={<CaptchaField captcha={captcha} disabled={codeBusy} />}
              captchaMissing={captcha.missing}
              others={hasRows ? otherWays : undefined}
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
                className="min-h-10"
                busy={busy}
                disabled={waiting || !username || !pass || captcha.missing}
              >
                {busy ? t.login.submitting : t.login.submit}
              </Button>
              {(providers.forgot || codeOffered) && (
                <div data-slot="password-choices" className="flex flex-wrap items-center justify-center gap-x-5">
                  {providers.forgot && (
                    <Link to="/forgot" className={QUIET}>
                      {tm.links.forgot}
                    </Link>
                  )}
                  {codeOffered && (
                    <button type="button" className={QUIET} onClick={() => void codeInstead()} disabled={finding}>
                      {finding ? ts.emailCode.sending : ts.emailCode.useCode}
                    </button>
                  )}
                </div>
              )}
            </form>
          )}
          {(step === 'identify' || step === 'password') && hasRows && otherWays}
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

// The sign-up a right code opened for an address no account has: an optional name, and the agreement to
// the terms, or to the content rules when the site has no terms (docs/api.md, "POST /api/auth/email/signup").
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
  const [accept, setAccept] = useState(false)
  const [busy, setBusy] = useState(false)
  // The filter refused the name: said at the field, with what was typed still in it.
  const [nameError, setNameError] = useState('')
  const notice = useNotice()
  const setError = notice.say
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setNameError('')
    if (!accept) {
      setError(tm.register.termsRequired)
      return
    }
    setBusy(true)
    notice.hold()
    try {
      const r = await api.emailSignup({
        ticket: signup.ticket,
        ...(name.trim() ? { name: name.trim() } : {}),
        acceptTerms: accept,
        lang,
      })
      if (r.request) onRequested(r.request)
      else onDone(r)
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === 'signup_expired') onExpired(err.message)
      else if (err instanceof ApiError && err.code === 'content_refused') setNameError(err.message)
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
        error={nameError}
        onChange={(e) => {
          setName(e.target.value)
          setNameError('')
        }}
        autoComplete="name"
        className="h-10"
        autoFocus
      />
      <Agreement
        termsUrl={signup.termsUrl ?? ''}
        privacyUrl={signup.privacyUrl ?? ''}
        checked={accept}
        onChange={setAccept}
      />
      <Button type="submit" data-carry="submit" className="min-h-10" busy={busy}>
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

// On a fault page, for somebody who has used the pages of this device: the way to them.
function OpenDevicePages({ place }: { place: DevicePlace }) {
  const { local } = place
  if (!local?.used) return null
  return (
    <Button type="button" variant="ghost" size="lg" className="px-5" onClick={() => void openDevicePages(local)}>
      {te.open}
    </Button>
  )
}
