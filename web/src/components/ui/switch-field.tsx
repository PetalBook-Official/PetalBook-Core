import { useId, type ComponentProps } from 'react'
import { CHECK_LABEL } from '@/lib/listRow'
import { Switch } from './switch'

// A switch with its words beside it: the name, and what it does in a second line. Every switch in a form is this one; a
// row of settings, whose control is on the right, is `SettingsRow` with a `Switch`.
export function SwitchField({
  label,
  help,
  ...props
}: Omit<ComponentProps<typeof Switch>, 'aria-label' | 'aria-describedby'> & { label: string; help?: string }) {
  const helpId = useId()
  return (
    <label className={`${CHECK_LABEL} min-w-0 cursor-pointer gap-x-3 text-sm`}>
      <Switch {...props} aria-label={label} aria-describedby={help ? helpId : undefined} />
      <span className="min-w-0 break-words">
        {label}
        {help && (
          <span id={helpId} className="block text-xs text-muted-foreground">
            {help}
          </span>
        )}
      </span>
    </label>
  )
}
