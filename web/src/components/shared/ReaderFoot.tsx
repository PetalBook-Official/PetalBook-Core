import { useAuthHelp, useSession } from '@/api/hooks'
import { SiteFoot } from '@/components/links/SiteFoot'
import { useAuthTenant } from '@/pages/auth/authTenant'

// The site's links under a page opened by its link, for somebody who is not signed in (docs/api.md, "Links"). Whoever is
// signed in has them in the app.
export function ReaderFoot() {
  const session = useSession().data
  const signedOut = session?.mode === 'accounts' && !session.user
  const { links } = useAuthHelp(useAuthTenant(), signedOut)
  if (!signedOut) return null
  return (
    <footer className="shrink-0 group-data-[keyboard-shell]/shell:hidden print:hidden" data-slot="reader-foot">
      <SiteFoot links={links} place="shared" />
    </footer>
  )
}
