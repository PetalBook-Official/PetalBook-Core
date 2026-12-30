import { optionLabel } from '@/lib/optionLabel'
import type { DailyOption } from '@/api/types'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Checkbox } from '@/components/ui/checkbox'

// The two small controls the places that choose external daily-text interfaces share (the administrators' default and
// a space's own choice): the options of a built-in interface, as checkboxes with an "All" state, and the buttons that
// put the chosen interfaces of a language in order.

export interface ChoiceWords {
  // "All": nothing is sent to the service, which gives every kind.
  all: string
  // The name of an option (`categories`); the key itself when the words do not know it.
  optionName: (key: string) => string
  remove: (name: string) => string
}

export function OptionChoices({
  options,
  chosen,
  onChange,
  words,
  disabled,
  owner,
}: {
  options: DailyOption[]
  // The values chosen by option key; none for a key is all of them.
  chosen: Record<string, string[]> | undefined
  onChange: (next: Record<string, string[]>) => void
  words: ChoiceWords
  disabled?: boolean
  // What the options belong to (an interface id), for the ids of the controls.
  owner: string
}) {
  return (
    <>
      {options.map((opt) => {
        const picked = chosen?.[opt.key] ?? []
        if (opt.kind === 'path') {
          // One of the values, the default when none is chosen.
          const value = picked[0] ?? opt.default ?? opt.values[0]?.value ?? ''
          return (
            <div key={opt.key} className="grid min-w-0 gap-1.5" data-slot="api-options" data-option={opt.key}>
              <label htmlFor={`opt-${owner}-${opt.key}`} className="text-xs font-medium text-muted-foreground">
                {words.optionName(opt.key)}
              </label>
              <NativeSelect
                id={`opt-${owner}-${opt.key}`}
                value={value}
                disabled={disabled}
                onChange={(e) => {
                  const next = { ...chosen }
                  if (e.target.value === opt.default) delete next[opt.key]
                  else next[opt.key] = [e.target.value]
                  onChange(next)
                }}
              >
                {opt.values.map((v) => (
                  <option key={v.value} value={v.value}>
                    {optionLabel(v)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )
        }
        const set = (values: string[]) => {
          const next = { ...chosen }
          // Every value is the same as none: nothing is sent.
          if (values.length === 0 || values.length === opt.values.length) delete next[opt.key]
          else next[opt.key] = opt.values.map((v) => v.value).filter((v) => values.includes(v))
          onChange(next)
        }
        return (
          <fieldset
            key={opt.key}
            className="grid min-w-0 gap-1.5 border-0 p-0"
            data-slot="api-options"
            data-option={opt.key}
            disabled={disabled}
          >
            <legend className="mb-1 text-xs font-medium text-muted-foreground">{words.optionName(opt.key)}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              <label className="flex items-center gap-1.5 text-sm">
                <Checkbox
                  id={`opt-${owner}-${opt.key}-all`}
                  data-value=""
                  checked={picked.length === 0}
                  onChange={() => set([])}
                />
                {words.all}
              </label>
              {opt.values.map((v) => (
                <label key={v.value} className="flex items-center gap-1.5 text-sm">
                  <Checkbox
                    id={`opt-${owner}-${opt.key}-${v.value}`}
                    data-value={v.value}
                    checked={picked.includes(v.value)}
                    onChange={(e) => set(e.target.checked ? [...picked, v.value] : picked.filter((x) => x !== v.value))}
                  />
                  {optionLabel(v)}
                </label>
              ))}
            </div>
          </fieldset>
        )
      })}
    </>
  )
}

// Takes one chosen source out of its list.
export function RemoveSource({
  name,
  words,
  disabled,
  onRemove,
}: {
  name: string
  words: ChoiceWords
  disabled?: boolean
  onRemove: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-action="remove"
      aria-label={words.remove(name)}
      disabled={disabled}
      onClick={onRemove}
    >
      ×
    </Button>
  )
}
