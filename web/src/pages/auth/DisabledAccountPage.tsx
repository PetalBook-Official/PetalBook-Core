import { useState } from 'react'
import { useSession } from '@/api/hooks'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { AccountDataSection } from '@/components/settings/AccountDataSection'
import { useSignOut } from '@/components/layout/useSignOut'
import { Button } from '@/components/ui/button'
import { useNotice } from '@/lib/useNotice'
import { ts } from '@/i18n/signin'

// The session of an account a site administrator disabled (`restricted: true`, docs/api.md, "A disabled account's
// data"): the person sees this and nothing else. It says what happened, offers their account data (the same section the
// profile has, with its states) and signing out. The server refuses every other request, so there is nothing else to show.
export default function DisabledAccountPage() {
  const name = useSession().data?.user?.name ?? ''
  const [busy, setBusy] = useState(false)
  const { text: error, attempt, stale, say: setError, hold, settle } = useNotice()

  const endSession = useSignOut()
  const signOut = async () => {
    setBusy(true)
    hold()
    if (await endSession({ held: true, onError: setError })) return
    settle()
    setBusy(false)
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
          busy={busy && ts.disabled.signingOut}
          onClick={() => void signOut()}
        >
          {ts.disabled.signOut}
        </Button>
      </div>
    </AuthLayout>
  )
}
