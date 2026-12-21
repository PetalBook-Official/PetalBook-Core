import { useState, type FormEvent } from 'react'
import { Field, FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { ts } from '@/i18n/signin'

// The step after the address when a person signs in with a code sent to their email: "we sent a code to x@y, enter it".
// It only shows the step and hands the code to `onSubmit`; sending the code and checking it are the page's, once the
// server offers them (a capability of the sign-in options), so this component asks the server for nothing.
export function EmailCodeStep({
  address,
  onSubmit,
  onOther,
  busy,
  error,
}: {
  address: string
  onSubmit: (code: string) => void
  // Back to the first step, to give another address.
  onOther: () => void
  busy?: boolean
  error?: string
}) {
  const [code, setCode] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!busy && code.trim()) onSubmit(code.trim())
  }
  return (
    <form className="grid gap-4" onSubmit={submit} data-slot="email-code-step">
      <p className="text-center text-sm text-muted-foreground">{ts.emailCode.sent(address)}</p>
      <FormMessage>{error}</FormMessage>
      <Field
        label={ts.emailCode.code}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        autoComplete="one-time-code"
        inputMode="numeric"
        enterKeyHint="go"
        autoFocus
        required
      />
      <Button type="submit" disabled={busy || !code.trim()}>
        {busy ? ts.emailCode.submitting : ts.emailCode.submit}
      </Button>
      <button
        type="button"
        className="inline-flex min-h-10 items-center justify-center text-sm text-brand underline underline-offset-4"
        onClick={onOther}
      >
        {ts.emailCode.other}
      </button>
    </form>
  )
}
