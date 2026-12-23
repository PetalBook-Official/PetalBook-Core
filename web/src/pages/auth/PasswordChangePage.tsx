import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { applySession, keys, useAccount } from '@/api/hooks'
import type { SessionInfo } from '@/api/types'
import { AuthBars } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { PasswordForm } from '@/components/settings/SecurityPanel'
import { Button } from '@/components/ui/button'
import { useNotice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'

// A session held until the person chooses a new password (`hold: "password"`): they signed in with a temporary
// password an administrator set. They see this and nothing else, and can sign out. Choosing a password lifts the
// hold on the server; the session is then read again and the page they asked for shows.
export default function PasswordChangePage() {
  const account = useAccount(true)
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const { text: error, attempt, stale, say: setError, hold } = useNotice()

  const signOut = async () => {
    setBusy(true)
    hold()
    let idp: string | null
    try {
      idp = await api.logout()
    } catch (e) {
      setBusy(false)
      return setError(e instanceof ApiError ? e.message : t.auth.failed)
    }
    applySession(qc, null)
    // A SAML identity provider's own logout comes next, and sends the browser back to the sign-in page.
    if (idp) return window.location.assign(idp)
    navigate('/login', { replace: true })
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
        {error}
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
