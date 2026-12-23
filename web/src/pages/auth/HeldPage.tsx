import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { applySession, useAccount } from '@/api/hooks'
import { AuthBars } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { PasskeysSection } from '@/components/settings/PasskeysSection'
import { Button } from '@/components/ui/button'
import { canUsePasskeys } from '@/lib/shell'
import { useNotice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'

// A session held until a passkey is registered (`hold: "passkey"`): the person sees this and nothing else, and
// can sign out. The first passkey added lifts the hold (the session is read again), and the page it stood in for
// shows: the address is kept, so a consent page an MCP client sent the person to (/oauth/consent?req=…) comes back.
export default function HeldPage() {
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
      title={ts.held.title}
      intro={canUsePasskeys() ? ts.held.help : ts.held.helpInApp}
      step={account.isPending ? 'loading' : 'ready'}
    >
      {account.isPending ? (
        <AuthBars />
      ) : account.isError ? (
        <ErrorState
          message={t.fmt.labeled(ts.passkeys.loadFailed, account.error.message)}
          error={account.error}
          onRetry={() => void account.refetch()}
        />
      ) : (
        <PasskeysSection account={account.data} />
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
