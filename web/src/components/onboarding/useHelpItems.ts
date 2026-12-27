import { useNavigate } from 'react-router'
import { LifeBuoy, Route, ShieldCheck, type LucideIcon } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { administers } from '@/lib/access'
import { RepositoryIcon } from '@/lib/placeIcons'
import { useHelpUrl } from '@/lib/features'
import { requestOnboarding } from '@/lib/onboarding'
import { adminPath } from '@/lib/urls'
import { to } from '@/i18n/onboard'

// One does something in the app (`run`), or is a page outside it (`href`).
export type HelpItem = { key: string; label: string; Icon: LucideIcon } & (
  { run: () => void; href?: undefined } | { href: string; run?: undefined }
)

// What the help offers this person: in the sidebar's menu, and on a phone in "Me".
export function useHelpItems(): HelpItem[] {
  const session = useSession().data
  const navigate = useNavigate()
  const center = useHelpUrl()
  if (!session?.user) return []
  const accounts = session.mode === 'accounts'
  return [
    ...(center ? [{ key: 'center', label: to.help.center, Icon: LifeBuoy, href: center }] : []),
    { key: 'tour', label: to.help.tour, Icon: Route, run: () => requestOnboarding({ kind: 'tour' }) },
    ...(accounts
      ? [{ key: 'repo', label: to.help.repo, Icon: RepositoryIcon, run: () => requestOnboarding({ kind: 'repo' }) }]
      : []),
    ...(accounts && administers(session.user)
      ? [{ key: 'admin', label: to.help.admin, Icon: ShieldCheck, run: () => void navigate(adminPath('daily')) }]
      : []),
  ]
}
