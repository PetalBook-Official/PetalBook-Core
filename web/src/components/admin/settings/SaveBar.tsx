import { RotateCcw, Save } from 'lucide-react'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { floatingBarClass, useFloatingBar } from '@/components/ui/floating-bar'
import { tt } from '@/i18n/tenants'

const ts = tt.settings

// The page's one Save: a floating bar (ui/floating-bar) that is there while something is changed, with the count, a way
// to put everything back and the Save. While the requests go it is disabled and says so.
export function SaveBar({
  count,
  saving,
  onSave,
  onDiscard,
}: {
  count: number
  saving: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  const shown = count > 0
  useFloatingBar(shown)
  if (!shown) return null
  return (
    // The count is said once, by the status (read out when it changes), not again as a name of the bar.
    <div data-slot="save-bar" className={floatingBarClass}>
      <span className="pr-1 text-sm font-medium" role="status">
        {ts.unsaved(count)}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-10 sm:h-8"
        disabled={saving}
        onClick={onDiscard}
        data-slot="save-bar-discard"
      >
        <RotateCcw aria-hidden="true" />
        {ts.discard}
      </Button>
      <Button
        type="button"
        size="sm"
        className="h-10 sm:h-8"
        disabled={saving}
        onClick={onSave}
        data-slot="save-bar-save"
      >
        {saving ? <Spinner /> : <Save aria-hidden="true" />}
        {saving ? ts.saving : ts.saveAll(count)}
      </Button>
    </div>
  )
}
