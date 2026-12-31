import { useState } from 'react'
import { Building2 } from 'lucide-react'
import { Notice } from '@/components/layout/Notice'
import { useSignOut } from '@/components/layout/useSignOut'
import { torg } from '@/i18n/orgs'

// The notice of a session that is for one organization only (docs/api.md, "SSO onto an existing account"): its single
// sign-on signed the person in by their address's domain, so the rest of the account (its settings, its personal
// home, its other organizations) answers session_scoped. It says so and leads to the sign-in page that does not
// send them back through the organization (?local=1), where their own password or passkey opens the whole account.
export function ScopedBanner({ org }: { org: string }) {
  const signOut = useSignOut()
  const [busy, setBusy] = useState(false)
  const signInFully = async () => {
    setBusy(true)
    if (!(await signOut({ to: '/login?local=1' }))) setBusy(false)
  }
  return (
    <Notice
      kind="scoped"
      tone="general"
      role="region"
      label={torg.scoped.region}
      slot="scoped-banner"
      icon={<Building2 />}
      text={
        <>
          {torg.scoped.notice(org)}
          <span className="sr-only"> {torg.scoped.more}</span>
        </>
      }
      actions={[{ label: torg.scoped.signInFully, busy, onClick: () => void signInFully() }]}
    />
  )
}
