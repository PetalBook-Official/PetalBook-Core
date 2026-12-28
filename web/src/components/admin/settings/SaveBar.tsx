import { RotateCcw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { floatingBarClass, useBarPresence, useFloatingBar } from '@/components/ui/floating-bar'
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
  // On its way out the bar still says the count it had, and nothing in it can be pressed.
  const bar = useBarPresence(shown, count)
  if (!bar.render) return null
  return (
    // (On the narrowest phones the buttons do without their icons, so that the bar fits.)
    // The count is said once, by the status (read out when it changes), not again as a name of the bar.
    <div data-slot="save-bar" data-state={bar.state} inert={!shown} className={floatingBarClass}>
      <span className="pr-1 text-sm font-medium" role="status">
        {ts.unsaved(bar.last)}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={saving}
        onClick={onDiscard}
        data-slot="save-bar-discard"
      >
        <RotateCcw aria-hidden="true" className="max-[23rem]:hidden" />
        {ts.discard}
      </Button>
      <Button type="button" size="sm" busy={saving && ts.saving} onClick={onSave} data-slot="save-bar-save">
        <Save aria-hidden="true" className="max-[23rem]:hidden" />
        {ts.saveAll(bar.last)}
      </Button>
    </div>
  )
}
