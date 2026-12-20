import { MyExportsList } from '@/components/export/MyExportsList'
import { AccountDataSection } from './AccountDataSection'

// Data & exports (accounts mode): asking for the person's account data, and every export they asked to be made in the
// background, to download or delete. The section is listed for a signed-in person only.
export function DataPanel() {
  return (
    <div className="space-y-8">
      <AccountDataSection />
      <MyExportsList />
    </div>
  )
}
