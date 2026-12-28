import { d } from './words'

// A tab per language, "all languages" first.
export function LangTabs({
  langs,
  value,
  onChange,
  label,
}: {
  langs: string[]
  value: string
  onChange: (l: string) => void
  label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1">
      {langs.map((l) => (
        <button
          key={l || 'all'}
          type="button"
          role="tab"
          aria-selected={value === l}
          data-lang={l}
          onClick={() => onChange(l)}
          className={`inline-flex h-8 items-center rounded-full px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${value === l ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground'}`}
        >
          {l === '' ? d.allLanguages : l}
        </button>
      ))}
    </div>
  )
}
