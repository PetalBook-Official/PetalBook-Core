import { lazy, Suspense, useState } from 'react'
import { useLocation } from 'react-router'
import { useSession } from '@/api/hooks'
import { useConsoleAccess } from '@/api/admin'
import { AdminPagePlaceholder } from '@/components/skeletons'
import { shapeOfPath } from './adminShapes'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ErrorState } from '@/components/common'
import { TopBar } from '@/components/layout/TopBar'
import { useAdminAbsent } from '@/components/layout/adminAbsent'
import { tc } from '@/i18n/console'
import { adminReady, loadAdmin } from '@/lib/preload'

// The administration is a chunk of its own, fetched only by an administrator:
// the users, the spaces and the server's state are pages nobody else sees.
// It may have been read ahead (lib/preload), and is then drawn at once.
const LazyAdmin = lazy(loadAdmin)

// The ordinary page of an address that leads nowhere, beside the app's own sidebar.
export function NoAdministration() {
  useAdminAbsent()
  return <NotFoundPage />
}

// Whether there is an administration for the person could not be read: neither it nor "not found" is known to be right.
function Unread({ retry }: { retry: () => void }) {
  useAdminAbsent()
  return (
    <>
      <TopBar />
      <ErrorState message={tc.scopesFailed} onRetry={retry} />
    </>
  )
}

// The administration is for administrators of an accounts server. Anyone else,
// and a single-user server, gets the page that every unknown address gets, and
// never fetches the chunk.
export function AdminGate() {
  const session = useSession().data
  const access = useConsoleAccess()
  // Chosen once: the other of the two would be another component, and draw the console anew.
  const [AdminRoute] = useState(() => adminReady() ?? LazyAdmin)
  // Where the page will be, from the address alone.
  const shape = shapeOfPath(useLocation().pathname)
  if (access.pending) return <AdminPagePlaceholder shape={shape} />
  if (session?.mode === 'accounts' && access.retry) return <Unread retry={access.retry} />
  if (session?.mode !== 'accounts' || !access.open) return <NoAdministration />
  return (
    <Suspense fallback={<AdminPagePlaceholder shape={shape} />}>
      <AdminRoute />
    </Suspense>
  )
}
