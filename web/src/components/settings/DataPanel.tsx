import { useMyExports } from '@/api/myExports'
import { MyExportsList } from '@/components/export/MyExportsList'
import { AccountDataSection } from './AccountDataSection'

// Data & exports (accounts mode): every export the person asked to be made in the background, to download or delete,
// and below it, kept quiet, the request for a copy of their account data. The section is listed for a signed-in person only. Both parts read the one list.
export function DataPanel() {
  const list = useMyExports(true)
  return (
    <div className="space-y-8">
      <MyExportsList shared={list} />
      <AccountDataSection shared={list} />
    </div>
  )
}
