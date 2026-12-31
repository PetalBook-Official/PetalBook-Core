// What the site tells everyone, above the whole app: the bar, and the dialog with one's text. Accounts mode only. A view
// as a person, an emergency entry and a session for one organization (whose own bar says what it is) have no bar.
import { useSession } from '@/api/hooks'
import { useTenant } from '@/components/layout/TenantProvider'
import { viewAsId } from '@/lib/viewAs'
import { AnnouncementBar } from './AnnouncementBar'
import { AnnouncementDialog } from './AnnouncementDialog'
import { useDraftsLeaveQuestion } from './leaveDrafts'

export function Announcements() {
  const session = useSession().data
  const { emergency } = useTenant()
  const draftsQuestion = useDraftsLeaveQuestion()
  const signedIn = session?.mode === 'accounts' && !!session.user && viewAsId() === null && emergency === null
  if (!signedIn) return null
  return (
    <>
      <AnnouncementBar enabled={!session.user!.scoped} />
      <AnnouncementDialog />
      {draftsQuestion}
    </>
  )
}
