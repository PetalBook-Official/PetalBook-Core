import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Fingerprint, LogIn, Mail } from 'lucide-react'
import { api, ApiError, onNextPerson, setReverifyHost } from '@/api/client'
import type { ReverifyOffer } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { useSignOutTo } from '@/components/layout/useSignOut'
import { ChoiceRow, ChoiceRows } from '@/components/ui/choice-row'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Steps } from '@/components/ui/motion'
import { loginUrl } from '@/lib/auth'
import { useNotice } from '@/lib/useNotice'
import { keepMadeFor } from '@/lib/currentTenant'
import { hereAddress } from '@/lib/orgAddress'
import { leaveBy } from '@/lib/layers'
import { ts } from '@/i18n/signin'
import { goToAppForPasskey, useTenantHost } from '@/lib/orgHost'
import { getCredential, passkeyFailure, passkeysSupported } from '@/lib/webauthn'
import { t } from '@/i18n'
import { tr } from '@/i18n/reverify'
import {
  canUsePasskeys,
  externalSignIn,
  nativeOf,
  inShell,
  reauthenticate,
  reauthenticates,
  signsInByShell,
  type SheetAnswer,
} from '@/lib/shell'
import { signInFailure } from '@/components/auth/signInFailure'
import { ProviderIcon } from '@/components/auth/ProviderIcon'

// The step that asks a signed-in person to verify themselves again before a high-risk action (docs/api.md,
// "Re-verification for high-risk actions"). One dialog for every such action: the app registers it as the host of the
// API client (ReverifyHost), so a request the server answers `reverify_required` waits here, and is made again by
// itself once the person verified, with no reload and what they typed kept. It offers the ways the person has:
// a passkey first, then the password, then a code mailed to a verified address, and, for someone whose way in is a
// provider, signing in again. The one button that goes on is at the foot, right of Cancel: that of the field shown, or
// of the first way there is where none has a field; the other ways are choices above it.
//
// An action with a purpose (changing the password) takes a verification made for it alone, so every way says the
// purpose, and a provider is asked for this session instead of for a new one.

// Leaving the app to sign in again: a navigation, which a test replaces.
export const reverifyLeave = { to: (url: string) => leaveBy(() => window.location.assign(url)) }

// The clock, once a second while a deadline is still ahead (a cool-down, the wait before a new code), else still.
function useNow(...deadlines: number[]): number {
  const [now, setNow] = useState(0)
  const latest = Math.max(0, ...deadlines)
  useEffect(() => {
    if (latest <= 0) return
    // The clock is read once a tick: with a second read it could stop while the page still shows a second to go.
    const tick = () => {
      const at = Date.now()
      setNow(at)
      return at
    }
    tick()
    const id = setInterval(() => {
      if (tick() >= latest) clearInterval(id)
    }, 1000)
    return () => clearInterval(id)
  }, [latest])
  return now
}

// How long before a new code may be asked for from this dialog (the server allows five an hour).
const RESEND_AFTER_MS = 30_000
const field = 'h-11 sm:h-9'

export function ReverifyDialog({
  offer,
  onVerified,
  onCancel,
}: {
  offer: ReverifyOffer
  onVerified: () => void
  onCancel: () => void
}) {
  const { purpose } = offer
  const formId = useId()
  // A passkey that cannot be used here is not offered.
  const methods = offer.methods.filter((m) => m !== 'passkey' || canUsePasskeys())
  const has = (m: ReverifyOffer['methods'][number]) => methods.includes(m)
  const [step, setStep] = useState<'choose' | 'code'>('choose')
  // On an organization's own host a passkey is used on the app's host.
  const tenantHost = useTenantHost()
  const [busy, setBusy] = useState<'passkey' | 'password' | 'send' | 'code' | 'leave' | null>(null)
  const { text: error, attempt, stale, say: setError, hold, settle } = useNotice()
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')
  // When a refusal for trying too much ends, and when another code may be asked for.
  const [coolUntil, setCoolUntil] = useState(0)
  const [resendAt, setResendAt] = useState(0)
  const now = useNow(coolUntil, resendAt)
  const cooling = coolUntil > now
  const failed = (e: unknown, wrong: string): string => {
    if (e instanceof ApiError && e.code === 'rate_limited') {
      setCoolUntil(Date.now() + (e.retryAfter ?? 60) * 1000)
      return ''
    }
    if (e instanceof ApiError) return e.code === 'reverify_failed' ? wrong : e.message
    return tr.failed
  }

  const presentPasskey = async () => {
    if (busy) return
    if (tenantHost) return goToAppForPasskey(tenantHost)
    if (!passkeysSupported()) return setError(inShell() ? tr.passkeyUnsupportedInApp : tr.passkeyUnsupported)
    setBusy('passkey')
    hold()
    const madeFor = keepMadeFor()
    try {
      const { ceremony, options } = await api.reverifyPasskeyBegin(purpose)
      const credential = await getCredential(options)
      await madeFor(() => api.reverifyPasskeyFinish(ceremony, credential))
      return onVerified()
    } catch (e) {
      if (e instanceof ApiError) setError(failed(e, tr.passkeyFailed))
      else setError(passkeyFailure(e) === 'canceled' ? tr.passkeyCanceled : tr.passkeyFailed)
    }
    settle()
    setBusy(null)
  }

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !password || cooling) return
    setBusy('password')
    hold()
    try {
      await api.reverifyPassword(password, purpose)
      return onVerified()
    } catch (err) {
      setError(failed(err, tr.wrongPassword))
      setPassword('')
    }
    settle()
    setBusy(null)
  }

  const sendCode = async () => {
    if (busy || cooling) return
    setBusy('send')
    hold()
    try {
      const r = await api.reverifyEmailBegin(purpose)
      setSentTo(r.address)
      setCode('')
      setResendAt(Date.now() + RESEND_AFTER_MS)
      setStep('code')
    } catch (e) {
      setError(failed(e, tr.failed))
    }
    settle()
    setBusy(null)
  }

  const submitCode = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || code.length !== 6 || cooling) return
    setBusy('code')
    hold()
    try {
      await api.reverifyEmailFinish(code)
      return onVerified()
    } catch (err) {
      setError(failed(err, tr.wrongCode))
      setCode('')
    }
    settle()
    setBusy(null)
  }

  // Signing in again: through a linked provider, or, with none, from the sign-in page. In an app that opens the
  // system's sheet the page stays.
  const inSheet = purpose ? signsInByShell() : reauthenticates()
  const [leaving, setLeaving] = useState('')
  const signOut = useSignOutTo()
  const signingOut = useRef<AbortController | null>(null)
  useEffect(() => () => signingOut.current?.abort(), [])
  const signInAgain = async (start?: string, provider = '') => {
    if (busy) return
    setBusy('leave')
    setLeaving(provider)
    if (start && (purpose || inSheet)) {
      hold()
      const madeFor = keepMadeFor()
      const native = nativeOf(offer.signin.find((p) => p.slug === provider))
      try {
        let answer: SheetAnswer
        if (purpose) {
          const begun = await api.startReverifySignIn(provider, purpose, hereAddress())
          if (!('link' in begun)) return reverifyLeave.to(begun.url)
          answer = await externalSignIn({ provider: begun.provider, link: begun.link, ...native })
        } else answer = await reauthenticate({ provider, ...native })
        if (answer.result === 'signedIn') return await madeFor(async () => onVerified())
        if (answer.result === 'failed') setError(signInFailure(answer.code))
      } catch (e) {
        setError(e instanceof ApiError ? e.message : tr.failed)
      }
      settle()
      setLeaving('')
      return setBusy(null)
    }
    if (start) return reverifyLeave.to(`/api${start.replace(/^\/api/, '')}?return=${encodeURIComponent(hereAddress())}`)
    // As every way to sign out: what was not sent is asked about, over this dialog.
    hold()
    const { signal } = (signingOut.current = new AbortController())
    if (await signOut({ to: loginUrl(hereAddress()), signal, onError: setError })) return onCancel()
    settle()
    setBusy(null)
  }

  const resendIn = resendAt > now ? t.auth.wait(Math.max(1, Math.ceil((resendAt - now) / 1000))) : ''
  const message = cooling ? tr.wait : error
  const providers = has('signin') ? offer.signin : []
  const signInOnly = has('signin') && methods.length === 1

  // The way whose button is at the foot: that of the field shown or, where no way has one, the first there is. One among
  // several providers is nobody's first.
  const atFoot = has('password')
    ? 'password'
    : has('passkey')
      ? 'passkey'
      : has('email')
        ? 'email'
        : has('signin') && providers.length < 2
          ? 'signin'
          : null
  const passkeyButton = (
    <Button type="button" busy={busy === 'passkey'} disabled={busy !== null} onClick={() => void presentPasskey()}>
      <Fingerprint aria-hidden="true" />
      {busy === 'passkey' ? tr.passkeyWorking : tenantHost ? ts.login.passkeyOnApp(tenantHost.app) : tr.passkey}
    </Button>
  )
  const emailButton = (
    <Button type="button" busy={busy === 'send'} disabled={busy !== null || cooling} onClick={() => void sendCode()}>
      <Mail aria-hidden="true" />
      {busy === 'send' ? tr.emailSending : tr.emailMe}
    </Button>
  )
  const signInButton =
    providers.length > 0 ? (
      providers.map((p) => (
        <Button
          key={p.slug || p.start}
          type="button"
          busy={leaving !== '' && leaving === p.slug}
          disabled={busy !== null}
          onClick={() => void signInAgain(p.start, p.slug)}
        >
          <ProviderIcon icon={p.icon} plain />
          {tr.signInWith(p.name)}
        </Button>
      ))
    ) : (
      <Button
        type="button"
        disabled={busy !== null}
        busy={busy === 'leave' && tr.signInAgain}
        onClick={() => void signInAgain()}
      >
        {tr.signInAgain}
      </Button>
    )
  const submit = (kind: 'password' | 'code', ready: boolean, label: string) => (
    // One element for each step, so that the first press on a step is never the end of one on the step before.
    <Button
      key={kind}
      type="submit"
      form={`${formId}-${kind}`}
      busy={busy === kind}
      disabled={busy !== null || !ready || cooling}
    >
      {busy === kind ? tr.verifying : label}
    </Button>
  )
  const primary =
    step === 'code'
      ? submit('code', code.length === 6, tr.codeSubmit)
      : atFoot === 'password'
        ? submit('password', password !== '', tr.passwordSubmit)
        : atFoot === 'passkey'
          ? passkeyButton
          : atFoot === 'email'
            ? emailButton
            : atFoot === 'signin'
              ? signInButton
              : null

  // The other ways: a list of its own, one row each, however many there are.
  const passkeyInBody = has('passkey') && atFoot !== 'passkey'
  const emailInBody = has('email') && atFoot !== 'email'
  const signInInBody = has('signin') && atFoot !== 'signin'

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent sheet data-testid="reverify-dialog" aria-describedby="reverify-help">
        <DialogHeader>
          <DialogTitle>{tr.title}</DialogTitle>
          <DialogDescription id="reverify-help">{tr.help}</DialogDescription>
        </DialogHeader>
        <Steps step={step} depth={step === 'code' ? 1 : 0} className="flex flex-col gap-4">
          {step === 'choose' ? (
            <>
              {methods.length === 0 && offer.methods.includes('passkey') && (
                <p className="text-sm text-muted-foreground">{tr.passkeyUnsupportedInApp}</p>
              )}
              {has('password') && (
                <form id={`${formId}-password`} onSubmit={(e) => void submitPassword(e)} noValidate>
                  <Field
                    label={tr.passwordLabel}
                    help={tr.passwordHelp}
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    autoFocus={!has('passkey')}
                    className={field}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </form>
              )}
              {signInOnly && <p className="text-sm text-muted-foreground">{tr.signInOnly}</p>}
              {(passkeyInBody || emailInBody || signInInBody) && (
                <div role="group" aria-label={tr.others} className="flex flex-col gap-2">
                  {!signInOnly && <p className="text-xs text-muted-foreground">{tr.others}</p>}
                  <ChoiceRows data-slot="reverify-ways">
                    {passkeyInBody && (
                      <ChoiceRow
                        icon={<Fingerprint aria-hidden="true" />}
                        name={tr.rowPasskey}
                        label={tenantHost ? ts.login.passkeyOnApp(tenantHost.app) : tr.passkey}
                        busy={busy === 'passkey'}
                        disabled={busy !== null}
                        onClick={() => void presentPasskey()}
                      />
                    )}
                    {emailInBody && (
                      <ChoiceRow
                        icon={<Mail aria-hidden="true" />}
                        name={tr.rowEmail}
                        label={tr.emailMe}
                        busy={busy === 'send'}
                        disabled={busy !== null || cooling}
                        onClick={() => void sendCode()}
                      />
                    )}
                    {signInInBody &&
                      providers.map((p) => (
                        <ChoiceRow
                          key={p.slug || p.start}
                          icon={<ProviderIcon icon={p.icon} />}
                          name={p.name}
                          label={tr.signInWith(p.name)}
                          busy={busy === 'leave' && leaving === p.slug}
                          disabled={busy !== null}
                          onClick={() => void signInAgain(p.start, p.slug)}
                        />
                      ))}
                    {signInInBody && providers.length === 0 && (
                      <ChoiceRow
                        icon={<LogIn aria-hidden="true" />}
                        name={tr.signInAgain}
                        busy={busy === 'leave'}
                        disabled={busy !== null}
                        onClick={() => void signInAgain()}
                      />
                    )}
                  </ChoiceRows>
                </div>
              )}
              {has('signin') && (
                <p className="text-xs text-muted-foreground">
                  {providers.length === 0 ? tr.signInHelp : inSheet ? tr.signInHelpInApp : tr.providerHelp}
                </p>
              )}
            </>
          ) : (
            <form id={`${formId}-code`} className="flex flex-col gap-3" onSubmit={(e) => void submitCode(e)} noValidate>
              <p className="text-sm" role="status">
                {tr.emailSent(sentTo)}
              </p>
              <Field
                label={tr.codeLabel}
                help={tr.codeHelp}
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                autoFocus
                className={`${field} tracking-widest tabular-nums`}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy !== null || resendAt > now || cooling}
                  onClick={() => void sendCode()}
                >
                  {resendAt > now ? tr.resendIn(resendIn) : tr.resend}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => {
                    setStep('choose')
                    setError('')
                  }}
                >
                  {tr.otherWays}
                </Button>
              </div>
            </form>
          )}
          <FormNotice attempt={attempt} stale={stale}>
            {message}
          </FormNotice>
        </Steps>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            {tr.cancel}
          </Button>
          {primary}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// The host the app mounts once: it registers the dialog with the API client, shows it while a request waits, and
// answers every request that arrives meanwhile with the same outcome. One that needs a verification for a purpose has
// a turn of its own after a dialog that is for something else.
export function ReverifyHost() {
  const [offer, setOffer] = useState<ReverifyOffer | null>(null)
  const waiting = useRef<{
    purpose: ReverifyOffer['purpose']
    promise: Promise<boolean>
    resolve: (ok: boolean) => void
  } | null>(null)
  useEffect(
    () =>
      setReverifyHost(async function ask(o): Promise<boolean> {
        const now = waiting.current
        if (now) {
          const ok = await now.promise
          return ok && o.purpose && o.purpose !== now.purpose ? ask(o) : ok
        }
        let resolve: (ok: boolean) => void = () => undefined
        const promise = new Promise<boolean>((r) => (resolve = r))
        waiting.current = { purpose: o.purpose, promise, resolve }
        setOffer(o)
        return promise
      }),
    [],
  )
  // What was asked of one person is not put to the next, whose session the buttons here would act on.
  useEffect(
    () =>
      onNextPerson(() => {
        waiting.current?.resolve(false)
        waiting.current = null
        setOffer(null)
      }),
    [],
  )
  const finish = (ok: boolean) => {
    const w = waiting.current
    waiting.current = null
    setOffer(null)
    w?.resolve(ok)
  }
  return offer ? <ReverifyDialog offer={offer} onVerified={() => finish(true)} onCancel={() => finish(false)} /> : null
}
