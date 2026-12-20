import { useMyExports } from '@/api/myExports'
import { MyExportsList } from '@/components/export/MyExportsList'
import { AccountDataSection } from './AccountDataSection'

// Data & exports (accounts mode): asking for the person's account data, and every export they asked to be made in the
// background, to download or delete. The section is listed for a signed-in person only. Both parts read the one list.
export function DataPanel() {
  const list = useMyExports(true)
  return (
    <div className="space-y-8">
      <AccountDataSection shared={list} />
      <MyExportsList shared={list} />
    </div>
  )
}
