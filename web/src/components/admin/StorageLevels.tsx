import { useEffect, useId, useRef } from 'react'
import type { OwnLevel, StoragePreview, StoragePreviewCounts } from '@/api/types'
import { Radio } from '@/components/ui/radio'
import { Reveal } from '@/components/ui/motion'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { longDate } from '@/lib/time'
import { tor } from '@/i18n/ownRepo'
import { ts } from '@/i18n/storage'

export const LEVELS: readonly OwnLevel[] = ['off', 'suggest', 'new', 'all']

// The four levels, one under another. `every`: each says what it does; else only the chosen one does. A refusal of the
// chosen one stands beside it.
export function LevelChoice({
  label,
  value,
  onChange,
  every,
  refused,
  disabled,
}: {
  label: string
  value: OwnLevel
  onChange: (level: OwnLevel) => void
  every: boolean
  refused: string
  disabled: boolean
}) {
  const r = ts.admin.remotes
  // The save bar is at the foot of the page: a refusal is brought into view, where its reason is.
  const at = useRef<HTMLSpanElement>(null)
  const id = useId()
  useEffect(() => {
    if (refused) at.current?.scrollIntoView?.({ block: 'nearest' })
  }, [refused])
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1" data-slot="level-choice">
      {LEVELS.map((level) => {
        const chosen = level === value
        const said = every || chosen
        const no = chosen && refused
        const described = [said ? `${id}-${level}-help` : '', no ? `${id}-${level}-no` : ''].filter(Boolean).join(' ')
        return (
          <label
            key={level}
            data-level={level}
            className={`${CHECK_LABEL} min-h-11 cursor-pointer gap-x-3 rounded-lg px-3 py-2.5 text-sm transition-colors duration-base ${chosen ? 'bg-muted/60' : 'hover:bg-muted/40'}`}
          >
            <Radio
              name={label}
              className={CHECK_LINE}
              checked={chosen}
              disabled={disabled}
              onChange={() => onChange(level)}
              aria-label={r.scopeOptions[level]}
              aria-describedby={described || undefined}
            />
            <span className="min-w-0">
              <span className="block font-medium">{r.scopeOptions[level]}</span>
              {said && (
                <span id={`${id}-${level}-help`} className="block text-xs text-muted-foreground">
                  {r.scopeHelp[level]}
                </span>
              )}
              {no && (
                <span
                  id={`${id}-${level}-no`}
                  ref={at}
                  role="alert"
                  className="pb-fade mt-1 block text-xs text-destructive"
                  data-slot="level-refused"
                >
                  {refused}
                </span>
              )}
            </span>
          </label>
        )
      })}
    </div>
  )
}

// The counts of the preview while notes and attachments go by one rule: a space is done when both are, so what either
// still lacks is counted. They are counted apart by the server, which says no more of the spaces that lack both.
export function joinedCounts(p: StoragePreview): StoragePreview {
  const a = p.assets
  if (!a) return p
  const more = (k: 'due' | 'released' | 'people' | 'organizations') => Math.max(p[k], a[k])
  const due = more('due')
  const stay = Math.max(p.stay, a.stay)
  const total = Math.max(...[p, a].map((c: StoragePreviewCounts) => c.own + c.due + c.stay))
  return {
    ...p,
    due,
    stay,
    own: Math.max(0, Math.min(p.own, total - due - stay)),
    released: more('released'),
    people: more('people'),
    organizations: more('organizations'),
    deadline: p.deadline ?? a.deadline,
  }
}

// What saving would do, before it is done: notes and attachments are named apart only when they are set apart.
export function PreviewBox({ preview, separate }: { preview: StoragePreview | undefined; separate: boolean }) {
  const r = tor.rules
  const shown = !!preview && preview.refused === ''
  const groups: { title: string; lines: string[] }[] = []
  if (shown) {
    const p = separate ? preview : joinedCounts(preview)
    const n: string[] = []
    if (p.stay) n.push(r.stay(p.stay))
    if (p.own) n.push(r.ownAlready(p.own))
    if (p.due) n.push(r.due(p.due, p.people, p.organizations))
    if (p.released) n.push(r.released(p.released))
    if (p.deadline) n.push(r.lastDay(longDate(p.deadline)))
    groups.push({ title: separate ? r.notesLabel : '', lines: n })
    const a = separate ? p.assets : undefined
    if (a) {
      const lines: string[] = []
      if (a.due) lines.push(r.assetsDue(a.due, a.people, a.organizations))
      if (a.released) lines.push(r.released(a.released))
      if (a.deadline) lines.push(r.lastDay(longDate(a.deadline)))
      if (a.inHistory) lines.push(r.inHistory)
      groups.push({ title: r.assetsLabel, lines })
    }
  }
  const told = groups.filter((g) => g.lines.length > 0)
  return (
    <Reveal open={shown}>
      {shown && (
        <div className="grid gap-1.5 rounded-lg bg-muted/50 px-3 py-2.5 text-sm" data-slot="storage-preview">
          <p className="font-medium">{r.preview}</p>
          {(told.length ? told : [{ title: '', lines: [r.noChange] }]).map((g) => (
            <div key={g.title}>
              {g.title && <h5 className="text-xs font-medium">{g.title}</h5>}
              <ul className="grid gap-0.5 text-xs text-muted-foreground">
                {g.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Reveal>
  )
}
