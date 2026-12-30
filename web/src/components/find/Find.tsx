// The search at the top of a list of sections, the person's settings' and the administration's: a field, and in the
// list's place what it finds.

import { useEffect, useRef, type KeyboardEvent, type Ref } from 'react'
import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ROWS } from '@/components/layout/menuParts'
import { scrollFadeUpDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { tfd } from '@/i18n/find'
import { ROW, ROW_SECOND, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import type { Entry } from './types'
import type { Find } from './useFind'

const optionId = (find: Find, i: number) => `${find.id}-${i}`

export function FindField({
  find,
  onChoose,
  ref,
}: {
  find: Find
  onChoose: (e: Entry) => void
  ref?: Ref<HTMLInputElement>
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // The keys that write Chinese are the input method's.
    if (e.nativeEvent.isComposing) return
    const many = find.hits.length
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && many) {
      e.preventDefault()
      find.setActive((find.active + (e.key === 'ArrowDown' ? 1 : many - 1)) % many)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const hit = find.hits[find.active]
      if (hit) onChoose(hit)
    } else if (e.key === 'Escape' && find.query) {
      // Emptied first; the next one closes what is around.
      e.preventDefault()
      e.stopPropagation()
      find.setQuery('')
    }
  }
  return (
    <label data-slot="find-field" className="relative flex min-w-0 items-center touch-hit-y">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
      <Input
        ref={ref}
        type="text"
        role="combobox"
        inputMode="search"
        enterKeyHint="search"
        aria-label={tfd.label}
        aria-expanded={find.searching && find.hits.length > 0}
        aria-controls={`${find.id}-list`}
        aria-activedescendant={find.hits.length ? optionId(find, find.active) : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        placeholder={tfd.label}
        value={find.query}
        onFocus={find.start}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        className="pr-9 pl-8"
      />
      {find.query && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tfd.clear}
          data-slot="find-clear"
          className="absolute right-0.5 touch-hit"
          onClick={(e) => {
            const field = e.currentTarget.parentElement!.querySelector('input')
            find.setQuery('')
            field?.focus()
          }}
        >
          <X aria-hidden="true" />
        </Button>
      )}
      <span role="status" className="sr-only">
        {find.searching && find.ready ? (find.hits.length ? tfd.count(find.hits.length) : tfd.none) : ''}
      </span>
    </label>
  )
}

// `scrolls`: it has a scroll of its own, with the fade at its ends; otherwise it lies in the page's.
export function FindHits({
  find,
  onChoose,
  scrolls,
  className = '',
}: {
  find: Find
  onChoose: (e: Entry) => void
  scrolls?: boolean
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  useScrollFadeDown(box)
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [find.active])
  if (!find.searching || !find.ready) return null
  return (
    <div
      ref={box}
      data-slot="find-hits"
      className={`${scrolls ? `${scrollFadeUpDownClass} [scrollbar-width:none] [&::-webkit-scrollbar]:hidden` : ''} ${className}`}
    >
      {find.hits.length === 0 ? (
        <p className="pb-fade px-2 py-2 text-sm text-muted-foreground">{tfd.none}</p>
      ) : (
        <ul id={`${find.id}-list`} role="listbox" aria-label={tfd.results} className={ROWS}>
          {find.hits.map((hit, i) => (
            <li
              key={hit.id}
              id={optionId(find, i)}
              role="option"
              aria-selected={i === find.active}
              data-find={hit.id}
              // The focus, and the keyboard of a phone, stay with the field until it is chosen.
              onMouseDown={(e) => e.preventDefault()}
              // One row has the ground: the one under the pointer is the one the keys are at, and the one chosen.
              onPointerMove={() => find.setActive(i)}
              onClick={() => {
                find.setActive(i)
                onChoose(hit)
              }}
              className={`${ROW} ${ROW_TWO} py-1 ${i === find.active ? 'bg-muted' : ''}`}
            >
              <span className="min-w-0 flex-1">
                <span className={`block ${ROW_TITLE}`}>{hit.title}</span>
                {hit.where && <span className={`block ${ROW_SECOND}`}>{hit.where}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
