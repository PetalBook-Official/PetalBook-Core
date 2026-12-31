import { useEffect, useState } from 'react'
import { Building2, LogIn } from 'lucide-react'
import { RowMenuButton, onBanner } from '@/components/layout/AppMenuButton'
import { useSignOut } from '@/components/layout/useSignOut'
import { Button } from '@/components/ui/button'
import { useTitleBanner } from '@/lib/titleBar'
import { torg } from '@/i18n/orgs'

// The bar of a session that is for one organization only (docs/api.md, "SSO onto an existing account"): its single
// sign-on signed the person in by their address's domain, so the rest of the account (its settings, its personal
// home, its other organizations) answers session_scoped. The bar says so and leads to the sign-in page that does not
// send them back through the organization (?local=1), where their own password or passkey opens the whole account.
// It sits where the view-as bar does (--banner-h, index.css), above everything and in the safe area.
export function ScopedBanner({ org }: { org: string }) {
  const signOut = useSignOut()
  const [busy, setBusy] = useState(false)
  const titleRow = useTitleBanner()
  useEffect(() => {
    document.documentElement.dataset.scoped = ''
    return () => void delete document.documentElement.dataset.scoped
  }, [])

  const signInFully = async () => {
    setBusy(true)
    if (!(await signOut({ to: '/login?local=1' }))) setBusy(false)
  }

  return (
    <div
      {...titleRow}
      role="region"
      aria-label={torg.scoped.region}
      data-slot="scoped-banner"
      className="window-banner fixed inset-x-0 top-0 z-50 flex h-(--banner-h) items-center gap-2 bg-sky-700 text-sm text-white shadow-sm dark:bg-sky-900"
    >
      {'data-titlebar-row' in titleRow && <RowMenuButton className={onBanner} />}
      <Building2 className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-medium">{torg.scoped.notice(org)}</span>
        <span className="max-sm:sr-only">
          <span aria-hidden="true"> </span>
          {torg.scoped.more}
        </span>
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        busy={busy && torg.scoped.signInFully}
        onClick={() => void signInFully()}
        aria-label={torg.scoped.signInFully}
        className="shrink-0 border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white max-sm:size-8 max-sm:px-0 dark:border-white/30 dark:bg-transparent dark:hover:bg-white/15"
      >
        <LogIn aria-hidden="true" />
        <span className="max-sm:sr-only">{torg.scoped.signInFully}</span>
      </Button>
    </div>
  )
}
