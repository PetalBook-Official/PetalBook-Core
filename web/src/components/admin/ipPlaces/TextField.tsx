import { useId, type ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BlockError, BlockPart, Changed } from '../settings/Changed'
import { partId, type Control } from './control'

// A text of the settings: its label, its help, whether it differs from the server, and what was refused of it.
export function TextField({
  c,
  field,
  label,
  help,
  value,
  onText,
  ...input
}: {
  c: Control
  // The server's name of the field.
  field: string
  label: string
  // Each a sentence or more, on a line of its own.
  help?: string | string[]
  value: string
  onText: (text: string) => void
} & Omit<ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const id = useId()
  return (
    <BlockPart id={partId(field)}>
      <Changed on={c.changed(field)}>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor={id}>{label}</Label>
          <Input
            id={id}
            className="min-h-9"
            autoComplete="off"
            spellCheck={false}
            aria-describedby={help ? `${id}-help` : undefined}
            disabled={c.disabled}
            value={value}
            onChange={(e) => onText(e.target.value)}
            {...input}
          />
          {help && (
            <p id={`${id}-help`} className="text-xs break-words text-muted-foreground">
              {[help].flat().map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </p>
          )}
        </div>
      </Changed>
      <BlockError id={partId(field)} />
    </BlockPart>
  )
}
