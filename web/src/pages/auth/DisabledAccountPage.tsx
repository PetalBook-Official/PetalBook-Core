import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { applySession, useSession } from '@/api/hooks'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { AccountDataSection } from '@/components/settings/AccountDataSection'
import { Button } from '@/components/ui/button'
import { useNotice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'

// The session of an account a site administrator disabled (`restricted: true`, docs/api.md, "A disabled account's
// data"): the person sees this and nothing else. It says what happened, offers their account data (the same section the
// profile has, with its states) and signing out. The server refuses every other request, so there is nothing else to show.
export default function DisabledAccountPage() {
  const name = useSession().data?.user?.name ?? ''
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
    <AuthLayout title={ts.disabled.title} intro={ts.disabled.help}>
      <div data-slot="disabled-account" className="grid min-w-0 gap-5">
        {name !== '' && (
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{ts.disabled.signedInAs(name)}</p>
        )}
        <AccountDataSection restricted />
        <FormNotice attempt={attempt} stale={stale}>
          {error}
        </FormNotice>
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          busy={busy}
          onClick={() => void signOut()}
        >
          {busy ? ts.disabled.signingOut : ts.disabled.signOut}
        </Button>
      </div>
    </AuthLayout>
  )
}
