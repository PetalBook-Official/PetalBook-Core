import { lazy, Suspense } from 'react'
import { useLocation } from 'react-router'
import { useSession } from '@/api/hooks'
import { useConsoleAccess } from '@/api/admin'
import { CodeWait } from '@/components/common'
import { AdminFrameSkeleton } from '@/components/skeletons'
import { shapeOfPath } from './adminShapes'
import { NotFoundPage } from '@/pages/NotFoundPage'

// The administration is a chunk of its own, fetched only by an administrator:
// the users, the spaces and the server's state are pages nobody else sees.
const AdminRoute = lazy(() => import('./AdminRoute'))

// The administration is for administrators of an accounts server. Anyone else,
// and a single-user server, gets the page that every unknown address gets, and
// never fetches the chunk.
export function AdminGate() {
  const session = useSession().data
  const access = useConsoleAccess()
  // Where the page will be, from the address alone.
  const shape = shapeOfPath(useLocation().pathname)
  if (access.pending) return <AdminFrameSkeleton shape={shape} />
  if (session?.mode !== 'accounts' || !access.open) return <NotFoundPage />
  return (
    <Suspense fallback={<CodeWait shape={<AdminFrameSkeleton shape={shape} />} />}>
      <AdminRoute />
    </Suspense>
  )
}
