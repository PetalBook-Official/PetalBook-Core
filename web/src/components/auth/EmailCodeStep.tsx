import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Field, FormMessage, FormNotice } from '@/components/auth/Field'
import { WaysReveal } from '@/components/auth/WaysReveal'
import { QUIET } from '@/components/auth/ProviderButtons'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { ts } from '@/i18n/signin'

// How many digits a mailed code has, and how long it works (docs/api.md, "Signing in with a mailed code"): fixed by
// the server, not settings.
export const CODE_LENGTH = 6
export const CODE_MINUTES = 10

// A text link or button of the step: 44px high at least, for a finger.
const LINK =
  'inline-flex min-h-11 items-center justify-center text-sm text-brand underline underline-offset-4 pb-press active:opacity-60'

// The step after the address when a person signs in with a code sent to their email: "a code was sent to x@y, enter
// it". It only shows the step and hands the code to `onSubmit`; sending and checking the code are the page's. The
// field takes the digits alone, so a code pasted whole (or with spaces) is the code, and a whole code is handed over
// at once.
export function EmailCodeStep({
  address,
  lead = ts.emailCode.sent(address),
  onSubmit,
  onOther,
  onResend,
  resendIn = 0,
  onPassword,
  busy,
  error,
  attempt = 0,
  stale,
  info,
  captcha,
  captchaMissing,
  others,
}: {
  address: string
  // What the step says first, when it is not that a code was just sent.
  lead?: string
  onSubmit: (code: string) => void
  // Back to the first step, to give another address; left out where the address is fixed (an invitation).
  onOther?: () => void
  // Send another code; offered once `resendIn` (seconds) is 0.
  onResend?: () => void
  resendIn?: number
  // Sign in with the password of the address instead.
  onPassword?: () => void
  busy?: boolean
  error?: string
  // Which refusal it is (the same words again are another one), and whether another code is being checked.
  attempt?: number
  stale?: boolean
  // A line that is not an error ("a new code was sent").
  info?: string
  // The captcha the server asks for before another code (wrong codes counted against the address, or the site's
  // rule), and whether it still needs an answer: another code waits for it.
  captcha?: ReactNode
  captchaMissing?: boolean
  // The other ways in (providers, passkey), behind "More ways to sign in".
  others?: ReactNode
}) {
  const [showOthers, setShowOthers] = useState(false)
  // The countdown is not read out every second: only that another code may be sent, once it ran.
  const [counted, setCounted] = useState(resendIn > 0)
  if (resendIn > 0 && !counted) setCounted(true)
  const [code, setCode] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  // A wrong code is cleared, for the next one, and the field takes focus again.
  const [seen, setSeen] = useState(attempt)
  if (attempt !== seen) {
    setSeen(attempt)
    setCode('')
  }
  useEffect(() => {
    if (attempt > 0) inputRef.current?.focus()
  }, [attempt])
  // The code last handed over: a whole code goes once, whether it was typed, pasted or submitted.
  const handed = useRef('')
  const hand = (c: string) => {
    if (busy || c.length !== CODE_LENGTH || c === handed.current) return
    handed.current = c
    onSubmit(c)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    hand(code)
  }
  const change = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, CODE_LENGTH)
    if (digits !== code) handed.current = ''
    setCode(digits)
    // The whole code, typed or pasted: go on without a click.
    if (digits.length === CODE_LENGTH) hand(digits)
  }
  return (
    <>
      <form className="flex flex-col gap-4" onSubmit={submit} data-slot="email-code-step">
        <p className="text-center text-sm text-balance break-words text-muted-foreground">{lead}</p>
        <FormNotice attempt={attempt} stale={stale}>
          {error}
        </FormNotice>
        <Reveal open={!!info && !error}>
          <FormMessage tone="info">{info}</FormMessage>
        </Reveal>
        <Field
          label={ts.emailCode.code}
          help={ts.emailCode.hint(CODE_MINUTES)}
          value={code}
          onChange={(e) => change(e.target.value)}
          inputRef={inputRef}
          name="code"
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="go"
          className="h-10 text-center font-mono text-lg tracking-[0.4em]"
          autoFocus
          required
        />
        <Button
          type="submit"
          data-carry="submit"
          className="min-h-10"
          busy={busy}
          disabled={code.length !== CODE_LENGTH}
        >
          {busy ? ts.emailCode.submitting : ts.emailCode.submit}
        </Button>
        {resendIn === 0 && captcha}
        <span className="sr-only" aria-live="polite">
          {counted && resendIn === 0 ? ts.emailCode.resendReady : ''}
        </span>
        <div className="flex justify-center">
          {onResend &&
            (resendIn > 0 ? (
              <span className="inline-flex min-h-11 items-center text-sm text-muted-foreground">
                {ts.emailCode.resendIn(resendIn)}
              </span>
            ) : (
              <button type="button" className={LINK} onClick={onResend} disabled={busy || captchaMissing}>
                {ts.emailCode.resend}
              </button>
            ))}
        </div>
        <div data-slot="code-choices" className="flex flex-wrap items-center justify-center gap-x-5">
          {onPassword && (
            <button type="button" className={QUIET} onClick={onPassword}>
              {ts.emailCode.usePassword}
            </button>
          )}
          {onOther && (
            <button type="button" className={QUIET} onClick={onOther}>
              {ts.emailCode.other}
            </button>
          )}
          {others && (
            <button
              type="button"
              className={QUIET}
              aria-label={ts.login.moreWays}
              aria-expanded={showOthers}
              onClick={() => setShowOthers(!showOthers)}
            >
              {ts.emailCode.moreWays}
            </button>
          )}
        </div>
      </form>
      <WaysReveal open={showOthers && !!others} className="grid gap-5">
        {others}
      </WaysReveal>
    </>
  )
}
