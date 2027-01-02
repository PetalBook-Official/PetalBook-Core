import { useNavigate } from 'react-router'
import { Route, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useConsoleAccess } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { administers } from '@/lib/access'
import { RepositoryIcon } from '@/lib/placeIcons'
import { requestOnboarding } from '@/lib/onboarding'
import { adminPath } from '@/lib/urls'
import { to } from '@/i18n/onboard'

export type HelpItem = { key: string; label: string; Icon: LucideIcon; run: () => void }

// What the app itself offers as help: under "Help" in the account menu, on a phone in "Me", and where there is no account
// menu in About. The help center is one of the site's links (components/links), which have places of their own.
export function useHelpItems(): HelpItem[] {
  const session = useSession().data
  const navigate = useNavigate()
  const { open } = useConsoleAccess()
  if (!session?.user) return []
  const accounts = session.mode === 'accounts'
  return [
    { key: 'tour', label: to.help.tour, Icon: Route, run: () => requestOnboarding({ kind: 'tour' }) },
    ...(accounts
      ? [{ key: 'repo', label: to.help.repo, Icon: RepositoryIcon, run: () => requestOnboarding({ kind: 'repo' }) }]
      : []),
    ...(accounts && open && administers(session.user)
      ? [{ key: 'admin', label: to.help.admin, Icon: ShieldCheck, run: () => void navigate(adminPath('daily')) }]
      : []),
  ]
}
