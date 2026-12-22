import { useMemo, useState } from 'react'
import { Eraser } from 'lucide-react'
import type { AdminDaily, KnownLanguage } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { SourceFields } from '@/components/settings/SourceFields'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { RequiredMark } from '@/components/ui/field-mark'
import { emptyDraft } from '@/lib/dailySettings'
import { canonicalTag } from '@/lib/langTags'
import type { DefaultState } from './defaultState'
import { LangTabs } from './LangTabs'
import { SourceRows } from './SourceRows'
import { d } from './words'
import { CARD_EDGE } from '@/lib/density'

// The editor of the server default: which kind it is, and what each kind needs (the sources of each language in order,
// or the pages of one space with a source for each language). It holds nothing itself but the tab being looked at: the
// state is the page's, and nothing is sent from here.
export function DefaultEditor({
  state,
  onChange,
  apis: allApis,
  providers,
  languages,
  spaces,
  known,
  extraTabs,
  disabled,
}: {
  state: DefaultState
  onChange: (patch: Partial<DefaultState>) => void
  // The interfaces the sources of a language may be (the built-in ones that are on, and our own).
  apis: AdminDaily['apis']
  providers: AdminDaily['providers']
  // The languages of the page (as they are now, saved or not).
  languages: string[]
  spaces: { id: string; name: string }[]
  // The common languages, to name a language by.
  known: readonly KnownLanguage[]
  // Languages that already have a source of their own for the space (so that none is out of reach).
  extraTabs: string[]
  disabled?: boolean
}) {
  const { kind, space, drafts } = state
  const set = onChange
  const items = spaces
  const [tab, setTab] = useState('')
  const tabs = useMemo(() => {
    const seen = new Set<string>([''])
    const out = ['']
    for (const l of [...languages, ...extraTabs, ...Object.keys(drafts)]) {
      const c = canonicalTag(l) ?? l
      if (c !== '' && !seen.has(c.toLowerCase())) {
        seen.add(c.toLowerCase())
        out.push(c)
      }
    }
    return out
  }, [languages, extraTabs, drafts])
  const draft = drafts[tab] ?? { ...emptyDraft(), mode: 'own' as const }
  return (
    <>
      <div role="radiogroup" aria-label={d.defaultTitle} className="grid gap-2">
        {(['none', 'list', 'space', 'api'] as const).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="daily-default"
              checked={kind === k}
              disabled={disabled}
              onChange={() => set({ kind: k })}
            />
            {d.defaultKinds[k]}
          </label>
        ))}
      </div>
      {kind === 'list' && <p className="text-xs break-words text-muted-foreground">{d.defaultListHelp}</p>}
      {kind === 'api' && (
        <div className={`grid grid-cols-1 gap-3 rounded-lg border p-4 ${CARD_EDGE}`} data-slot="default-apis">
          <p className="text-xs break-words text-muted-foreground">{d.defaultApiHelp}</p>
          <SourceRows
            state={state}
            onChange={set}
            apis={allApis}
            providers={providers}
            languages={languages}
            spaces={spaces}
            known={known}
            disabled={disabled}
          />
        </div>
      )}
      {kind === 'space' && (
        <div className={`grid grid-cols-1 gap-4 rounded-lg border p-4 ${CARD_EDGE}`}>
          <FormMessage tone="info">{d.spaceWarning}</FormMessage>
          <div className="grid gap-1.5">
            <Label htmlFor="daily-default-space">
              {d.spaceLabel}
              <RequiredMark />
            </Label>
            <NativeSelect
              id="daily-default-space"
              aria-required="true"
              value={space}
              disabled={disabled}
              onChange={(e) => set({ space: e.target.value })}
            >
              <option value="">{d.spaceChoose}</option>
              {space !== '' && !items.some((s) => s.id === space) && <option value={space}>{space}</option>}
              {items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <LangTabs langs={tabs} value={tab} onChange={setTab} label={d.languagesTitle} />
          <p className="text-xs break-words text-muted-foreground">{d.sourceHelp}</p>
          <SourceFields
            draft={draft}
            disabled={disabled}
            onChange={(next) =>
              set({ drafts: { ...drafts, [tab]: { ...(drafts[tab] ?? emptyDraft()), ...next, mode: 'own' } } })
            }
          />
          {drafts[tab] && (
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  const next = { ...drafts }
                  delete next[tab]
                  set({ drafts: next })
                }}
              >
                <Eraser aria-hidden="true" />
                {d.sourceClear}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
