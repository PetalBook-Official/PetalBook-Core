import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Field, FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { ts } from '@/i18n/signin'

// How many digits a mailed code has, and how long it works (docs/api.md, "Signing in with a mailed code"): fixed by
// the server, not settings.
export const CODE_LENGTH = 6
export const CODE_MINUTES = 10

// A text link or button of the step: 44px high at least, for a finger.
const LINK = 'inline-flex min-h-11 items-center justify-center text-sm text-brand underline underline-offset-4'

// The step after the address when a person signs in with a code sent to their email: "a code was sent to x@y, enter
// it". It only shows the step and hands the code to `onSubmit`; sending and checking the code are the page's. The
// field takes the digits alone, so a code pasted whole (or with spaces) is the code, and a whole code is handed over
// at once.
export function EmailCodeStep({
  address,
  onSubmit,
  onOther,
  onResend,
  resendIn = 0,
  onPassword,
  busy,
  error,
  info,
}: {
  address: string
  onSubmit: (code: string) => void
  // Back to the first step, to give another address.
  onOther: () => void
  // Send another code; offered once `resendIn` (seconds) is 0.
  onResend?: () => void
  resendIn?: number
  // Sign in with the password of the address instead.
  onPassword?: () => void
  busy?: boolean
  error?: string
  // A line that is not an error ("a new code was sent").
  info?: string
}) {
  const [code, setCode] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  // A wrong code is cleared, for the next one, and the field takes focus again.
  const [seenError, setSeenError] = useState(error)
  if (error !== seenError) {
    setSeenError(error)
    if (error) setCode('')
  }
  useEffect(() => {
    if (error) inputRef.current?.focus()
  }, [error])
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
    <form className="grid gap-4" onSubmit={submit} data-slot="email-code-step">
      <p className="text-center text-sm text-muted-foreground">{ts.emailCode.sent(address)}</p>
      <FormMessage>{error}</FormMessage>
      {info && !error && <FormMessage tone="info">{info}</FormMessage>}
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
        maxLength={CODE_LENGTH + 4}
        enterKeyHint="go"
        className="h-10 text-center font-mono text-lg tracking-[0.4em]"
        autoFocus
        required
      />
      <Button type="submit" className="h-10" disabled={busy || code.length !== CODE_LENGTH}>
        {busy ? ts.emailCode.submitting : ts.emailCode.submit}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        {onResend &&
          (resendIn > 0 ? (
            <span className="inline-flex min-h-11 items-center text-sm text-muted-foreground" aria-live="polite">
              {ts.emailCode.resendIn(resendIn)}
            </span>
          ) : (
            <button type="button" className={LINK} onClick={onResend} disabled={busy}>
              {ts.emailCode.resend}
            </button>
          ))}
        {onPassword && (
          <button type="button" className={LINK} onClick={onPassword}>
            {ts.login.usePassword}
          </button>
        )}
      </div>
      <button type="button" className={`${LINK} justify-self-center`} onClick={onOther}>
        {ts.emailCode.other}
      </button>
    </form>
  )
}
