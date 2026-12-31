import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { ttd } from '@/i18n/todos'
import { useReminding } from '@/lib/reminders'
import { openReminderSettings } from '@/lib/shell'

// Why the phone will not remind, or not at the minute, with the way to the system's setting (docs/api.md, "A phone
// without an account"). Nothing where all is well, and nowhere but on a phone that shows the reminders.
export function RemindersNotice({ className }: { className?: string }) {
  const reminding = useReminding()
  const of = reminding?.notices === 'off' ? 'notices' : reminding?.notices === 'on' && !reminding.exact ? 'exact' : null
  return (
    <Reveal open={of !== null}>
      {of && (
        <div
          data-slot="reminders-notice"
          className={`flex flex-wrap items-center justify-between gap-2 ${className ?? ''}`}
        >
          <p className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">
            {of === 'notices' ? ttd.phone.noticesOff : ttd.phone.late}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => openReminderSettings(of)}>
            {of === 'notices' ? ttd.phone.openSettings : ttd.phone.allowExact}
          </Button>
        </div>
      )}
    </Reveal>
  )
}
