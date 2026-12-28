import { useId } from 'react'
import { Switch } from '@/components/ui/switch'
import { tk } from '@/i18n/kept'
import { inPhoneApp } from '@/lib/shell'

// "Keep your personal space on this device", in the tour and alone (KeepOffer).
export function KeepSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <div className="grid gap-2 rounded-xl bg-muted/60 p-4 text-sm" data-slot="keep-switch">
      <div className="flex items-center gap-4">
        <label htmlFor={id} className="min-w-0 flex-1 font-medium">
          {tk.offer.label}
        </label>
        <Switch id={id} checked={on} onCheckedChange={onChange} aria-describedby={`${id}-help`} />
      </div>
      <div id={`${id}-help`} className="grid gap-1 text-pretty text-muted-foreground">
        {/* (Only a phone waits for Wi-Fi.) */}
        <p>{inPhoneApp() ? tk.offer.help : tk.offer.helpComputer}</p>
        <p>{tk.offer.note}</p>
      </div>
    </div>
  )
}
