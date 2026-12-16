import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { SIZE_UNITS, sizeParts, sizeToBytes, type SizeUnit } from '@/lib/bytes'

// A size in bytes, typed as a number and a unit (KB, MB, GB, TB; base 1024). It shows the largest unit in which the size is
// whole (or has one decimal place) and sends the bytes, so that what is stored does not change; a size that is shown
// rounded keeps its exact bytes until the number is touched (they are the field's title). An empty number is none (null).
// A number that is no size is marked and not sent. When the value is changed from outside, the field shows that value.
export function SizeInput({
  value,
  onChange,
  label,
  unitLabel,
  disabled = false,
  invalid = false,
  id,
  className = '',
}: {
  // undefined: what is typed is no size (what onChange said last).
  value: number | null | undefined
  // undefined says that what is typed is no size: the caller must not save, and may say so.
  onChange: (bytes: number | null | undefined) => void
  label: string
  unitLabel: string
  disabled?: boolean
  invalid?: boolean
  id?: string
  className?: string
}) {
  const [shown, setShown] = useState(() => ({ ...sizeParts(value ?? null), seen: value }))
  // A value that is not the one this field last sent was changed from outside (an undo, a reload): show it.
  let now = shown
  if (!Object.is(shown.seen, value)) {
    now = { ...sizeParts(value ?? null), seen: value }
    setShown(now)
  }
  const bad = sizeToBytes(now.text, now.unit) === undefined
  const edit = (text: string, unit: SizeUnit) => {
    const bytes = sizeToBytes(text, unit)
    if (bytes === undefined) {
      setShown({ text, unit, seen: undefined })
      if (value !== undefined) onChange(undefined)
      return
    }
    setShown({ text, unit, seen: bytes })
    if (!Object.is(bytes, value)) onChange(bytes)
  }
  return (
    <div className={`flex w-full min-w-0 items-center gap-2 ${className}`} data-slot="size-input">
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        className="h-10 min-w-0 flex-1 lg:h-8"
        aria-label={label}
        aria-invalid={bad || invalid || undefined}
        disabled={disabled}
        title={typeof value === 'number' ? `${value} B` : undefined}
        value={now.text}
        onChange={(e) => edit(e.target.value, now.unit)}
      />
      <NativeSelect
        className="h-10 lg:h-8"
        wrapperClassName="w-[5.25rem] shrink-0"
        aria-label={unitLabel}
        disabled={disabled}
        value={now.unit}
        onChange={(e) => edit(now.text, e.target.value as SizeUnit)}
      >
        {SIZE_UNITS.map((u) => (
          <option key={u} value={u}>
            {u}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}
