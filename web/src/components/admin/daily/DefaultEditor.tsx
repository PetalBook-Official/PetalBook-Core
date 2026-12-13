import { useMemo, useState } from 'react'
import { Eraser } from 'lucide-react'
import type { AdminDaily } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ListButtons, moved, OptionChoices } from '@/components/settings/DailyChoices'
import { SourceFields } from '@/components/settings/SourceFields'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { RequiredMark } from '@/components/ui/field-mark'
import { emptyDraft } from '@/lib/dailySettings'
import { canonicalTag, matchTag } from '@/lib/langTags'
import type { DefaultState, Item } from './defaultState'
import { LangTabs } from './LangTabs'
import { d } from './words'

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
  // Languages that already have a source of their own for the space (so that none is out of reach).
  extraTabs: string[]
  disabled?: boolean
}) {
  const { kind, apis, options, space, drafts } = state
  const set = onChange
  const spaceItems = spaces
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
        <div className="grid grid-cols-1 gap-3 rounded-lg border p-4" data-slot="default-apis">
          <p className="text-xs break-words text-muted-foreground">{d.defaultApiHelp}</p>
          {[...languages, ...Object.keys(apis).filter((l) => l !== '' && !languages.includes(l)), ''].map((l) => {
            const items = apis[l] ?? []
            const setItems = (next: Item[]) =>
              // A language with no source is not a source: it is left out, so that nothing is changed by looking.
              set({ apis: Object.fromEntries(Object.entries({ ...apis, [l]: next }).filter(([, x]) => x.length > 0)) })
            const setItem = (i: number, patch: Partial<Item>) =>
              setItems(items.map((x, at) => (at === i ? ({ ...x, ...patch } as Item) : x)))
            const nameOf = (id: string) => allApis.find((a) => a.id === id)?.name ?? id
            const label = (i: Item) =>
              i.kind === 'api' ? nameOf(i.id) : i.kind === 'list' ? d.sourceLines : d.sourceSpace
            return (
              <div
                key={l || 'rest'}
                className="grid min-w-0 grid-cols-1 items-start gap-1.5 @xl:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]"
                data-lang={l}
              >
                <Label htmlFor={`daily-default-api-${l || 'rest'}`} className="break-words">
                  {l === '' ? d.defaultApiRest : d.defaultApiFor(l)}
                </Label>
                <div className="grid min-w-0 gap-2">
                  {items.length > 0 && (
                    <ol className="grid gap-2" data-slot="default-api-list">
                      {items.map((it, i) => {
                        const known = it.kind === 'api' ? allApis.find((a) => a.id === it.id) : undefined
                        const opts = it.kind === 'api' ? (providers.find((p) => p.id === it.id)?.options ?? []) : []
                        const key = it.kind === 'api' ? it.id : `${it.kind}-${i}`
                        return (
                          <li
                            key={key}
                            data-api-item={it.kind === 'api' ? it.id : undefined}
                            data-source-kind={it.kind}
                            className="grid min-w-0 gap-1.5 rounded-lg border p-2"
                          >
                            <div className="flex min-w-0 items-center justify-between gap-2">
                              <span className="min-w-0 text-sm break-words">
                                {i + 1}. {label(it)}
                                {it.kind === 'api' && (!known || !known.enabled) && (
                                  <span className="text-xs text-muted-foreground"> ({d.defaultApiOff})</span>
                                )}
                              </span>
                              <ListButtons
                                name={label(it)}
                                first={i === 0}
                                last={i === items.length - 1}
                                disabled={disabled}
                                onUp={() => setItems(moved(items, i, -1))}
                                onDown={() => setItems(moved(items, i, 1))}
                                onRemove={() => setItems(items.filter((_, at) => at !== i))}
                                words={d.choice}
                              />
                            </div>
                            {it.kind === 'space' && (
                              <div className="grid gap-2">
                                <NativeSelect
                                  aria-label={d.spaceLabel}
                                  value={it.space}
                                  disabled={disabled}
                                  onChange={(e) => setItem(i, { space: e.target.value })}
                                >
                                  <option value="">{d.spaceChoose}</option>
                                  {it.space !== '' && !spaceItems.some((sp) => sp.id === it.space) && (
                                    <option value={it.space}>{it.space}</option>
                                  )}
                                  {spaceItems.map((sp) => (
                                    <option key={sp.id} value={sp.id}>
                                      {sp.name}
                                    </option>
                                  ))}
                                </NativeSelect>
                                <SourceFields
                                  draft={it.draft}
                                  onChange={(draft) => setItem(i, { draft })}
                                  disabled={disabled}
                                />
                              </div>
                            )}
                            {opts.length > 0 && it.kind === 'api' && (
                              <OptionChoices
                                options={opts}
                                chosen={options[it.id]}
                                owner={`${l || 'rest'}-${it.id}`}
                                words={d.choice}
                                disabled={disabled}
                                onChange={(next) => {
                                  const out = { ...options }
                                  if (Object.keys(next).length === 0) delete out[it.id]
                                  else out[it.id] = next
                                  set({ options: out })
                                }}
                              />
                            )}
                          </li>
                        )
                      })}
                    </ol>
                  )}
                  <NativeSelect
                    id={`daily-default-api-${l || 'rest'}`}
                    value=""
                    disabled={disabled}
                    onChange={(e) => {
                      const v = e.target.value
                      if (v === '') return
                      if (v === '@list') setItems([...items, { kind: 'list' }])
                      else if (v === '@space') setItems([...items, { kind: 'space', space: '', draft: emptyDraft() }])
                      else setItems([...items, { kind: 'api', id: v }])
                    }}
                  >
                    <option value="">{items.length === 0 ? d.defaultApiNone : d.defaultApiAdd}</option>
                    <optgroup label={d.sourceInterfaces}>
                      {allApis
                        .filter((a) => !items.some((x) => x.kind === 'api' && x.id === a.id))
                        .filter((a) => l === '' || !a.builtin || matchTag(l, a.languages ?? [a.lang]) !== null)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                            {a.enabled ? '' : ` (${d.enabledOff})`}
                          </option>
                        ))}
                    </optgroup>
                    {!items.some((x) => x.kind === 'list') && <option value="@list">{d.sourceLines}</option>}
                    <option value="@space">{d.sourceSpace}</option>
                  </NativeSelect>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {kind === 'space' && (
        <div className="grid grid-cols-1 gap-4 rounded-lg border p-4">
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
