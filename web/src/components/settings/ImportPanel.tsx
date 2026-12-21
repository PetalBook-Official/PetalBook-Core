import { ExportSection } from './ExportSection'
import { ImportSection } from './SyncPanel'

// Importing has a page of its own (folder choice, progress, the report); this section is the way to it. The space's
// export is below it: importing writes pages and is for those who may write, exporting only reads them.
export function ImportPanel({ space, canWrite }: { space: string; canWrite: boolean }) {
  return (
    <div className="space-y-8">
      {canWrite && <ImportSection space={space} />}
      <ExportSection />
    </div>
  )
}
