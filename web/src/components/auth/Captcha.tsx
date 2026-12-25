import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { api, ApiError } from '@/api/client'
import type { CaptchaAnswer, CaptchaChallenge, CaptchaContext, CaptchaProvider } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Reveal, Swap } from '@/components/ui/motion'
import { ts } from '@/i18n/signin'

// The captcha of a form (docs/api.md, "Captcha"): whether one is needed is asked of the server, and the answer
// is what the form sends with its request. The self-hosted image is an `id` and a typed `answer`; the
// third-party widgets (Turnstile, reCAPTCHA, hCaptcha) hand back a `token`.

export interface CaptchaState {
  challenge: CaptchaChallenge | null
  required: boolean
  loading: boolean
  loadError: string
  // The question itself has to wait. It is asked again by itself, and only said where the form cannot go on without it.
  later: boolean
  // The first question had its answer, whatever it was.
  asked: boolean
  answer: string
  setAnswer: (v: string) => void
  setToken: (v: string) => void
  // Bumped when a widget has to start over.
  resets: number
  // Asks again (a new image, a widget reset). `account` is the username a login is for; without one, the last one given is kept.
  // `needed`: the server has refused for want of one.
  refresh: (account?: string, needed?: boolean) => Promise<void>
  // As `refresh`, unless it is known from a moment ago that none is needed for this account.
  askFor: (account: string) => void
  // What to send with the request, or undefined when none is needed or none is ready.
  value: () => CaptchaAnswer | undefined
  // True when a captcha is required and there is nothing to send yet.
  missing: boolean
}

// How long an answer that none is needed is taken as still good.
const FREE_MS = 60_000

// `tenant` is the slug of the organization the form is opened for: its captcha settings are the ones asked.
export function useCaptcha(
  ctx: CaptchaContext,
  { auto = true, tenant }: { auto?: boolean; tenant?: string } = {},
): CaptchaState {
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null)
  const [loading, setLoading] = useState(auto)
  const [loadError, setLoadError] = useState('')
  const [later, setLater] = useState(false)
  const [asked, setAsked] = useState(false)
  const [answer, setAnswer] = useState('')
  const [token, setTokenState] = useState('')
  const [resets, setResets] = useState(0)
  const seq = useRef(0)
  // The username last asked about, so "another image" asks about the same one.
  const lastAccount = useRef<string | undefined>(undefined)
  const retry = useRef(0)
  // Until when none is needed for an account, and whether there is a challenge that is being answered.
  const free = useRef(new Map<string, number>())
  const open = useRef(false)

  // Asks the server; only the latest question's answer is kept.
  const run = useCallback(
    function run(account?: string, needed = false): Promise<void> {
      const mine = ++seq.current
      clearTimeout(retry.current)
      return api.captcha(ctx, account, tenant).then(
        (c) => {
          if (mine !== seq.current) return
          open.current = c.required
          if (c.required) free.current.delete(account ?? '')
          else free.current.set(account ?? '', Date.now() + FREE_MS)
          setChallenge(c)
          setLater(false)
          setLoadError('')
          setAsked(true)
          setAnswer('')
          setTokenState('')
          setResets((n) => n + 1)
          setLoading(false)
        },
        (e: unknown) => {
          if (mine !== seq.current) return
          setAsked(true)
          if (e instanceof ApiError && e.code === 'rate_limited') {
            setLater(needed || open.current)
            // Not while the image there is may still be typed in: a new one would take the answer away.
            if (needed || !open.current)
              retry.current = window.setTimeout(() => void run(account, needed), (e.retryAfter ?? 60) * 1000)
          } else setLoadError(ts.captcha.loadFailed)
          setLoading(false)
        },
      )
    },
    [ctx, tenant],
  )
  const refresh = useCallback(
    (account?: string, needed = false) => {
      if (account !== undefined) lastAccount.current = account
      setLoading(true)
      setLoadError('')
      setLater(false)
      return run(lastAccount.current, needed)
    },
    [run],
  )
  const askFor = (account: string) => {
    if ((free.current.get(account) ?? 0) < Date.now() || open.current) return void refresh(account)
    // A question about another account that is still on its way says nothing of this one.
    seq.current++
    clearTimeout(retry.current)
    lastAccount.current = account
    setLater(false)
    setLoadError('')
    setLoading(false)
  }

  useEffect(() => {
    if (auto) void run()
  }, [auto, run])
  useEffect(() => () => clearTimeout(retry.current), [])

  const required = challenge?.required === true
  const value = (): CaptchaAnswer | undefined => {
    if (!required) return undefined
    if (challenge?.provider === 'image')
      return challenge.id && answer.trim() ? { id: challenge.id, answer: answer.trim() } : undefined
    return token ? { token } : undefined
  }
  return {
    challenge,
    required,
    loading,
    loadError,
    later,
    asked,
    answer,
    setAnswer,
    setToken: setTokenState,
    resets,
    refresh,
    askFor,
    value,
    missing: required && value() === undefined,
  }
}

// The captcha of a form, which opens when the server asks for one and closes when it no longer does.
export function CaptchaField(props: { captcha: CaptchaState; disabled?: boolean }) {
  const { loadError, later, required } = props.captcha
  return (
    <Reveal open={required || later || loadError !== ''}>
      <CaptchaBody {...props} />
    </Reveal>
  )
}

function Later() {
  return (
    <p role="status" className="text-xs text-muted-foreground">
      {ts.login.rateLimited}
    </p>
  )
}

function CaptchaBody({ captcha, disabled }: { captcha: CaptchaState; disabled?: boolean }) {
  const c = captcha.challenge
  if (captcha.later && !c?.required) return <Later />
  if (captcha.loadError && !c?.required) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {captcha.loadError}{' '}
        <button
          type="button"
          className="inline-flex min-h-10 items-center underline underline-offset-4 pb-press active:opacity-60"
          onClick={() => void captcha.refresh()}
        >
          {ts.finish.retry}
        </button>
      </p>
    )
  }
  if (!c?.required) return null
  if (c.provider === 'image') {
    return (
      <div className="grid gap-2" data-slot="captcha">
        <div className="flex min-w-0 items-center gap-2">
          {c.image && (
            <Swap on={c.image} className="max-w-[70%]">
              <img src={c.image} alt={ts.captcha.imageAlt} className="h-12 max-w-full rounded-md border bg-white" />
            </Swap>
          )}
          <Button
            type="button"
            variant="outline"
            className="min-h-10"
            disabled={captcha.loading || disabled}
            onClick={() => void captcha.refresh()}
          >
            {captcha.loading ? ts.captcha.refreshing : ts.captcha.refresh}
          </Button>
        </div>
        {captcha.later && <Later />}
        <Field
          label={ts.captcha.answer}
          value={captcha.answer}
          onChange={(e) => captcha.setAnswer(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          className="h-10"
        />
      </div>
    )
  }
  return (
    <CaptchaWidget
      provider={c.provider!}
      siteKey={c.siteKey ?? ''}
      resets={captcha.resets}
      onToken={captcha.setToken}
    />
  )
}

// --- the third-party widgets --------------------------------------------------------------

interface WidgetApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string | number
  reset?: (id?: string | number) => void
  remove?: (id?: string | number) => void
  ready?: (fn: () => void) => void
}
const SCRIPTS: Record<
  Exclude<CaptchaProvider, 'image'>,
  { src: string; global: 'turnstile' | 'grecaptcha' | 'hcaptcha' }
> = {
  turnstile: { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', global: 'turnstile' },
  recaptcha: { src: 'https://www.google.com/recaptcha/api.js?render=explicit', global: 'grecaptcha' },
  hcaptcha: { src: 'https://js.hcaptcha.com/1/api.js?render=explicit', global: 'hcaptcha' },
}
const loading = new Map<string, Promise<void>>()
function loadScript(src: string): Promise<void> {
  const known = loading.get(src)
  if (known) return known
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src
    el.async = true
    el.defer = true
    el.onload = () => resolve()
    el.onerror = () => {
      loading.delete(src)
      reject(new Error('script'))
    }
    document.head.appendChild(el)
  })
  loading.set(src, p)
  return p
}
const globalApi = (name: string) => (window as unknown as Record<string, WidgetApi | undefined>)[name]

export function CaptchaWidget({
  provider,
  siteKey,
  resets,
  onToken,
}: {
  provider: Exclude<CaptchaProvider, 'image'>
  siteKey: string
  resets: number
  onToken: (t: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const widget = useRef<string | number | null>(null)
  const [failed, setFailed] = useState(false)
  const id = useId()
  const spec = SCRIPTS[provider]

  useEffect(() => {
    let live = true
    loadScript(spec.src)
      .then(
        () =>
          new Promise<WidgetApi>((resolve, reject) => {
            const api = globalApi(spec.global)
            if (!api) return reject(new Error('missing'))
            // reCAPTCHA can only render once its own `ready` has run.
            if (api.ready) api.ready(() => resolve(api))
            else resolve(api)
          }),
      )
      .then((api) => {
        if (!live || !host.current) return
        setFailed(false)
        host.current.replaceChildren()
        widget.current = api.render(host.current, {
          sitekey: siteKey,
          callback: (t: string) => onToken(t),
          'expired-callback': () => onToken(''),
          'error-callback': () => onToken(''),
        })
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
      const api = globalApi(spec.global)
      if (widget.current !== null) {
        try {
          api?.remove?.(widget.current)
        } catch {
          // The widget is already gone.
        }
        widget.current = null
      }
    }
  }, [spec, siteKey, onToken])

  // After a refusal the widget starts over, and what it handed back is no longer good.
  useEffect(() => {
    if (resets === 0 || widget.current === null) return
    try {
      globalApi(spec.global)?.reset?.(widget.current)
    } catch {
      // Nothing to reset.
    }
  }, [resets, spec])

  return (
    <div className="grid gap-1.5" data-slot="captcha" data-provider={provider}>
      <span id={id} className="text-sm font-medium">
        {ts.captcha.widgetLabel}
      </span>
      <div ref={host} role="group" aria-labelledby={id} className="min-h-[65px] max-w-full overflow-x-auto" />
      {failed && <p className="text-xs text-destructive">{ts.captcha.widgetLoadFailed}</p>}
    </div>
  )
}
