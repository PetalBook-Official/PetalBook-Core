import { useSession } from '@/api/hooks'
import { MyExportsList } from '@/components/export/MyExportsList'
import { ExportSection } from './ExportSection'
import { ImportSection } from './SyncPanel'

// Import & export. Importing has a page of its own (folder choice, progress, the report); the first part is the way to
// it, and is for those who may write. The space's export only reads its pages. Below them, for a signed-in person of an
// accounts server, are the exports made in the background, from every space: they are here also when the space offers
// neither part, or there is no space.
export function ImportPanel({ space, canWrite }: { space: string; canWrite: boolean }) {
  const session = useSession().data
  return (
    <div className="space-y-8">
      {canWrite && <ImportSection space={space} />}
      <ExportSection />
      {session?.mode === 'accounts' && !!session.user && <MyExportsList />}
    </div>
  )
}
