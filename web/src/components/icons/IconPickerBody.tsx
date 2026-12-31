import { useMemo, useState } from 'react'
import type { IconColor } from '@/api/types'
import { CORE_CATEGORIES } from '@/lib/icons/coreIcons'
import { ALL_ICONS, ALL_NAMES, SEARCH_TEXT } from '@/lib/icons/lucideAll'
import { readRecent } from '@/lib/icons/recent'
import { isIconName, isTextIcon } from '@/lib/icons/useIcons'
import { t } from '@/i18n'
import { ColorSwatches } from './ColorSwatches'
import { PageIcon } from './PageIcon'
import { ScrollDown } from '@/components/ui/scroll-down'

const PAGE = 120

// The body of the picker: the search, the recent icons, the colors, the categories and, behind a search or the "all"
// section, every Lucide icon. It imports the whole set, so it is a chunk of its own (see IconPicker).
export default function IconPickerBody({
  icon,
  color,
  colors = true,
  colorsOnlyForNames = false,
  onChange,
}: {
  icon: string
  color: IconColor | ''
  // Whether the colors are offered.
  colors?: boolean
  // Offer them only once a Lucide icon is chosen (an emoji or an image has the colors it has).
  colorsOnlyForNames?: boolean
  onChange: (next: { icon: string; color: IconColor | '' }) => void
}) {
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const recent = useMemo(
    () => readRecent().filter((n) => (isIconName(n) ? Object.hasOwn(ALL_ICONS, n) : isTextIcon(n))),
    [],
  )
  const q = query.trim().toLowerCase()
  // Every word has to be in the name, a tag or an alias.
  const found = useMemo(() => {
    if (!q) return []
    const words = q.split(/\s+/)
    return ALL_NAMES.filter((n) => words.every((w) => SEARCH_TEXT[n].includes(w)))
  }, [q])
  const pick = (name: string) => onChange({ icon: name, color })

  const cell = (name: string) => (
    <button
      key={name}
      type="button"
      role="option"
      aria-selected={icon === name}
      aria-label={isIconName(name) ? t.icons.pick(name) : name}
      title={name}
      onClick={() => pick(name)}
      className={`flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 motion-safe:transition-[background-color,transform] motion-safe:duration-press motion-safe:active:scale-90 ${icon === name ? 'bg-muted ring-1 ring-ring/60' : ''}`}
    >
      <PageIcon icon={name} color={color} className="size-5" />
    </button>
  )
  const grid = (names: readonly string[]) => (
    <div role="listbox" aria-label={t.icons.title} className="flex flex-wrap gap-0.5">
      {names.map(cell)}
    </div>
  )

  return (
    <div
      // In a low window, or over a keyboard, the dialog scrolls before the icons are gone.
      className="-m-1 flex min-h-56 flex-1 flex-col gap-3 overflow-y-auto p-1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-base"
      data-slot="icon-picker"
    >
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setShown(PAGE)
        }}
        placeholder={t.icons.search}
        aria-label={t.icons.searchLabel}
        className="h-11 w-full shrink-0 rounded-lg border bg-transparent px-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      {/* A little room on every side inside the scroller: the chosen icon's frame and the focus ring are drawn outside
          the button, and the scroller would cut them off at its edge. */}
      <ScrollDown both className="-mx-1 min-h-0 flex-1 space-y-4 px-1 pt-0.5 pr-2">
        {q ? (
          found.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t.icons.noResults}</p>
          ) : (
            <>
              {grid(found.slice(0, shown))}
              {found.length > shown && (
                <button
                  type="button"
                  onClick={() => setShown((n) => n + PAGE)}
                  className="h-8 w-full rounded-lg border text-sm hover:bg-muted pointer-coarse:h-9 touch-hit"
                >
                  {t.icons.showMore(Math.min(PAGE, found.length - shown))}
                </button>
              )}
            </>
          )
        ) : (
          <>
            {recent.length > 0 && (
              <section>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t.icons.recent}</h3>
                {grid(recent)}
              </section>
            )}
            {Object.entries(CORE_CATEGORIES).map(([key, names]) => (
              <section key={key}>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">
                  {t.icons.categories[key as keyof typeof t.icons.categories] ?? key}
                </h3>
                {grid(names)}
              </section>
            ))}
            <section>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t.icons.all}</h3>
              {grid(ALL_NAMES.slice(0, shown))}
              {ALL_NAMES.length > shown && (
                <button
                  type="button"
                  onClick={() => setShown((n) => n + PAGE * 3)}
                  className="mt-2 h-8 w-full rounded-lg border text-sm hover:bg-muted pointer-coarse:h-9 touch-hit"
                >
                  {t.icons.showMore(Math.min(PAGE * 3, ALL_NAMES.length - shown))}
                </button>
              )}
            </section>
          </>
        )}
      </ScrollDown>
      {colors && (!colorsOnlyForNames || isIconName(icon)) && (
        <div className="flex shrink-0 items-center gap-2 border-t pt-2" data-slot="icon-colors">
          <span className="shrink-0 text-xs text-muted-foreground">{t.icons.color}</span>
          <ColorSwatches color={color} onChange={(c) => onChange({ icon, color: c })} />
        </div>
      )}
    </div>
  )
}
