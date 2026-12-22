import { useState } from 'react'
import type { KnownLanguage } from '@/api/types'
import { Input } from '@/components/ui/input'
import { canonicalTag } from '@/lib/langTags'
import { d } from './words'

// A language to pick: the common ones, searchable by tag, native name or English name; any other valid language tag
// may be typed (and is offered as it is written canonically). Pressing Enter takes the typed tag, else the first match.
export function LanguagePicker({
  id,
  known,
  taken = [],
  onPick,
  disabled,
  required,
}: {
  id: string
  known: readonly KnownLanguage[]
  taken?: readonly string[]
  onPick: (tag: string) => void
  disabled?: boolean
  required?: boolean
}) {
  const [text, setText] = useState('')
  const q = text.trim().toLowerCase()
  const typed = q === '' ? null : canonicalTag(text)
  const matches = known.filter(
    (k) =>
      !taken.includes(k.tag) &&
      (q === '' ||
        k.tag.toLowerCase().includes(q) ||
        k.name.toLowerCase().includes(q) ||
        k.english.toLowerCase().includes(q)),
  )
  const extra = typed !== null && !known.some((k) => k.tag === typed) && !taken.includes(typed) ? typed : null
  const pick = (tag: string) => {
    onPick(tag)
    setText('')
  }
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5" data-slot="language-picker">
      <Input
        id={id}
        role="combobox"
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-label={d.languageSearch}
        aria-required={required ? 'true' : undefined}
        placeholder={d.languagePick}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          const first = typed ?? matches[0]?.tag
          if (first && !taken.includes(first)) pick(first)
        }}
        autoComplete="off"
        className="w-full max-w-sm min-w-0"
      />
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={d.languagesTitle}
        className="grid max-h-44 max-w-sm min-w-0 grid-cols-1 overflow-y-auto rounded-lg border"
      >
        {extra !== null && (
          <li role="option" aria-selected="false">
            <button
              type="button"
              data-tag={extra}
              disabled={disabled}
              onClick={() => pick(extra)}
              className="flex w-full min-w-0 items-center justify-between gap-2 px-3 py-1.5 max-md:px-4 text-left text-sm break-words outline-none hover:bg-muted focus-visible:bg-muted"
            >
              {d.languageTyped(extra)}
            </button>
          </li>
        )}
        {matches.map((k) => (
          <li key={k.tag} role="option" aria-selected="false">
            <button
              type="button"
              data-tag={k.tag}
              disabled={disabled}
              onClick={() => pick(k.tag)}
              className="flex w-full min-w-0 items-center justify-between gap-3 px-3 py-1.5 max-md:px-4 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
            >
              <span className="min-w-0 break-words">
                {k.name}
                {k.english !== k.name && <span className="text-muted-foreground"> · {k.english}</span>}
              </span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{k.tag}</span>
            </button>
          </li>
        ))}
        {matches.length === 0 && extra === null && (
          <li className="px-3 py-2 text-xs max-md:px-4 break-words text-muted-foreground" data-slot="language-none">
            {q !== '' && typed === null ? d.languageBad : d.languageNone}
          </li>
        )}
      </ul>
    </div>
  )
}
