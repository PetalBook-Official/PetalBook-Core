// A number of a setting: the usual values to press and then "Custom" with a field and its unit, or the field alone.
// Nothing is written until the person presses or types, so a stored number that is none of the usual ones shows as the
// custom one and stays as it is.

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Reveal } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { SizeInput } from '@/components/ui/size-input'
import { tt } from '@/i18n/tenants'
import type { Unit } from './units'

const ts = tt.settings

const CUSTOM = 'custom'

// The number as it is said, with its unit ("30 days", "1 year", "5 times").
export const amount = (unit: Unit | undefined, n: number) => (unit ? ts.amounts[unit](n) : String(n))

export function UsualValue({
  value,
  usual = [],
  say,
  unit,
  size = false,
  label,
  disabled,
  invalid = false,
  range,
  max,
  min,
  blocked,
  onChange,
}: {
  // null: empty. undefined: a size that was typed is none.
  value: number | null | undefined
  usual?: readonly (number | null)[]
  // A usual value in words.
  say: (n: number | null) => string
  unit?: Unit
  // Counts bytes: typed as a number and a unit of size.
  size?: boolean
  label: string
  disabled: boolean
  invalid?: boolean
  range?: readonly [number, number]
  max?: number
  min?: number
  // Why a value may not be picked; nothing for one that may.
  blocked?: (n: number | null) => string | undefined
  onChange: (v: number | null | undefined) => void
}) {
  // Whether "Custom" was pressed, kept while the value is the one last sent from here: an undo or a save closes it.
  const [kept, setKept] = useState({ typing: false, seen: value })
  let typing = kept.typing
  if (!Object.is(kept.seen, value)) {
    typing = false
    setKept({ typing: false, seen: value })
  }
  const custom = typing || !usual.includes(value as number | null)
  const send = (v: number | null | undefined, stay: boolean) => {
    setKept({ typing: stay, seen: v })
    if (!Object.is(v, value)) onChange(v)
  }
  const field = size ? (
    <SizeInput
      label={label}
      unitLabel={ts.sizeUnit(label)}
      className="max-w-56"
      disabled={disabled}
      invalid={invalid}
      value={value}
      onChange={(v) => send(v, true)}
    />
  ) : (
    <div className="flex items-center gap-2">
      <Input
        type="number"
        inputMode="numeric"
        className="h-10 w-28 bg-background lg:h-8"
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        min={min ?? range?.[0]}
        max={max ?? range?.[1]}
        value={typeof value === 'number' ? String(value) : ''}
        onChange={(e) => send(e.target.value === '' ? null : Number(e.target.value), true)}
      />
      {unit && (
        <span aria-hidden="true" data-slot="unit" className="text-sm text-muted-foreground">
          {ts.unitWords[unit]}
        </span>
      )}
    </div>
  )
  if (usual.length === 0) return field
  return (
    <div className="grid gap-2" data-slot="usual-value">
      <Segmented
        label={label}
        value={custom ? CUSTOM : String(value)}
        disabled={disabled}
        options={[
          ...usual.map((n) => ({
            value: String(n),
            label: say(n),
            description: blocked?.(n),
            disabled: blocked?.(n) !== undefined,
          })),
          { value: CUSTOM, label: ts.values.custom },
        ]}
        onChange={(v) => {
          if (v === CUSTOM) setKept({ typing: true, seen: value })
          else send(v === 'null' ? null : Number(v), false)
        }}
      />
      <Reveal open={custom}>{custom && field}</Reveal>
    </div>
  )
}
