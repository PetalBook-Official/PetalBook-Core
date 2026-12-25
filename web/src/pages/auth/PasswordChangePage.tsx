import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { keys, useAccount } from '@/api/hooks'
import type { SessionInfo } from '@/api/types'
import { AuthBars } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { PasswordForm } from '@/components/settings/SecurityPanel'
import { useSignOut } from '@/components/layout/useSignOut'
import { Button } from '@/components/ui/button'
import { useNotice } from '@/lib/useNotice'
import { useParamOnce } from '@/lib/useParamOnce'
import { signInFailure } from '@/components/auth/signInFailure'
import { t } from '@/i18n'
import { tr } from '@/i18n/reverify'
import { ts } from '@/i18n/signin'

// A session held until the person chooses a new password (`hold: "password"`): they signed in with a temporary
// password an administrator set. They see this and nothing else, and can sign out. Choosing a password lifts the
// hold on the server; the session is then read again and the page they asked for shows. Soon after the sign-in nothing
// more is asked; later the server asks for a verification first, as for any change of the password.
export default function PasswordChangePage() {
  const account = useAccount(true)
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const { text: error, attempt, stale, say: setError, hold, settle } = useNotice()

  // A verification at a provider that did not work comes back here.
  const verifyError = useParamOnce('reverify_error')
  const failure = error || (verifyError && t.fmt.labeled(tr.providerFailed, signInFailure(verifyError)))

  const endSession = useSignOut()
  const signOut = async () => {
    setBusy(true)
    hold()
    if (await endSession({ held: true, onError: setError })) return
    settle()
    setBusy(false)
  }

  return (
    <AuthLayout
      title={ts.held.passwordTitle}
      intro={ts.held.passwordHelp}
      step={account.isPending ? 'loading' : 'ready'}
    >
      {account.isPending ? (
        <AuthBars />
      ) : account.isError ? (
        <ErrorState message={account.error.message} error={account.error} onRetry={() => void account.refetch()} />
      ) : (
        <PasswordForm
          account={{ ...account.data, hasPassword: true }}
          onDone={() => qc.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, hold: null })}
        />
      )}
      <FormNotice attempt={attempt} stale={stale}>
        {failure}
      </FormNotice>
      <Button
        type="button"
        variant="outline"
        className="self-start"
        busy={busy && ts.held.signingOut}
        onClick={() => void signOut()}
      >
        {ts.held.signOut}
      </Button>
    </AuthLayout>
  )
}
