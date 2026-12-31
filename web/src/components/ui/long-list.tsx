import { useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n'
import { fold } from '@/lib/spaceList'

// A list as long as the data makes it: from this many entries on it can be searched.
const SEARCH_FROM = 10

// Search and rows in steps for a list that is all on the client: `first` entries are drawn (all of them when left out),
// `step` more at each press. A new query starts from the first ones again. `from`: how many it takes to be searched.
export function useLongList<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  { first = Infinity, step = first, from = SEARCH_FROM }: { first?: number; step?: number; from?: number } = {},
) {
  const [query, setQueryText] = useState('')
  const [count, setCount] = useState(first)
  const setQuery = (q: string) => {
    setQueryText(q)
    setCount(first)
  }
  const search = items.length >= from
  const q = search ? fold(query.trim()) : ''
  const found = q === '' ? items : items.filter((x) => fold(textOf(x)).includes(q))
  return {
    search,
    query,
    setQuery,
    // All that the search finds, drawn or not.
    found,
    shown: found.slice(0, count),
    none: q !== '' && found.length === 0,
    // How many the next step adds; 0 when everything is drawn.
    next: Math.max(0, Math.min(step, found.length - count)),
    showMore: () => setCount((n) => n + step),
  }
}

export function ListSearch({
  value,
  onChange,
  label,
  className = '',
}: {
  value: string
  onChange: (v: string) => void
  label: string
  className?: string
}) {
  return (
    <Input
      type="search"
      data-slot="list-search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      // Enter in a list's search is not the form's submit.
      onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      placeholder={label}
      aria-label={label}
      autoComplete="off"
      className={`w-full sm:max-w-xs ${className}`}
    />
  )
}

// Under a list drawn in steps: nothing found, or the next step.
// The button under a list that shows all of it, where its words stand under every such list.
export function ShowAll(props: Omit<ComponentProps<typeof Button>, 'type' | 'variant' | 'size' | 'className'>) {
  return <Button type="button" variant="ghost" size="sm" className="self-start justify-self-start" {...props} />
}

export function ListEnd({ none, next, onMore }: { none: boolean; next: number; onMore: () => void }) {
  return (
    <>
      {none && <p className="pb-fade text-sm text-muted-foreground">{t.longList.noMatch}</p>}
      {next > 0 && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" size="sm" onClick={onMore}>
            {t.longList.showMore(next)}
          </Button>
        </div>
      )}
    </>
  )
}
