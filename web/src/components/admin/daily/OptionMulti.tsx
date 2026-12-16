import { ChevronDown } from 'lucide-react'
import { lang } from '@/i18n'
import type { DailyOption } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { d } from './words'

const labelOf = (v: DailyOption['values'][number]) => (lang === 'en' ? v.label.en : v.label.zh) || v.value

// What the choice of a multi option comes to in words: "All" when nothing is chosen, else the chosen values.
export function optionSummary(opt: DailyOption, picked: readonly string[] | undefined): string {
  const chosen = opt.values.filter((v) => picked?.includes(v.value))
  return chosen.length === 0 ? d.choice.all : chosen.map(labelOf).join(lang === 'en' ? ', ' : '、')
}

// An option of an interface that takes any number of its values (the types of 一言): one dropdown, All until some are
// chosen. Choosing every value is the same as choosing none, as it always was: nothing is sent. The menu stays open
// while values are ticked.
export function OptionMulti({
  option,
  chosen,
  onChange,
  disabled,
  owner,
}: {
  option: DailyOption
  // The values chosen for this option; none is all of them.
  chosen: string[] | undefined
  // The values now chosen (an empty list is All).
  onChange: (values: string[]) => void
  disabled?: boolean
  owner: string
}) {
  const picked = chosen ?? []
  const name = d.choice.optionName(option.key)
  const set = (values: string[]) =>
    onChange(
      values.length === option.values.length ? [] : option.values.map((v) => v.value).filter((v) => values.includes(v)),
    )
  return (
    <div className="grid min-w-0 gap-1.5" data-slot="api-options" data-option={option.key}>
      <span id={`opt-${owner}-${option.key}-label`} className="text-xs font-medium text-muted-foreground">
        {name}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled}
          render={
            <Button
              type="button"
              variant="outline"
              data-slot="option-multi"
              aria-labelledby={`opt-${owner}-${option.key}-label opt-${owner}-${option.key}-value`}
              className="h-10 w-full min-w-0 justify-between gap-2 font-normal sm:h-8"
            />
          }
        >
          <span id={`opt-${owner}-${option.key}-value`} className="min-w-0 truncate">
            {optionSummary(option, picked)}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-(--anchor-width) min-w-56 overflow-y-auto">
          <DropdownMenuCheckboxItem
            data-value=""
            checked={picked.length === 0}
            closeOnClick={false}
            onCheckedChange={() => onChange([])}
          >
            {d.choice.all}
          </DropdownMenuCheckboxItem>
          {option.values.map((v) => (
            <DropdownMenuCheckboxItem
              key={v.value}
              data-value={v.value}
              checked={picked.includes(v.value)}
              closeOnClick={false}
              onCheckedChange={(on) => set(on ? [...picked, v.value] : picked.filter((x) => x !== v.value))}
            >
              {labelOf(v)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
