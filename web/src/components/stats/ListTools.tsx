import type { ReactNode } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

// What stands at the end of a statistics list's toolbar: the CSV, when it was read, and reading again.
export function ListTools({
  phone,
  exportLabel,
  exporting = false,
  exportDisabled,
  onExport,
  readAt,
  refreshLabel,
  refreshing,
  onRefresh,
}: {
  phone: boolean
  exportLabel: string
  // The words of a running export.
  exporting?: string | false
  exportDisabled: boolean
  onExport: () => void
  readAt: ReactNode
  refreshLabel: string
  refreshing: boolean
  onRefresh: () => void
}) {
  return (
    <>
      <Button
        type="button"
        variant="outline"
        title={exportLabel}
        // Its icon alone on a phone: the filter and the tools are one line there.
        size={phone ? 'icon' : 'default'}
        busy={exporting}
        disabled={exportDisabled}
        onClick={onExport}
      >
        <Download aria-hidden="true" />
        <span className={phone ? 'sr-only' : undefined}>{exportLabel}</span>
      </Button>
      {!phone && readAt}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={refreshLabel}
        title={refreshLabel}
        onClick={onRefresh}
      >
        <RefreshCw aria-hidden="true" className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />
      </Button>
    </>
  )
}
