import { useMemo, useState } from 'react'
import { SortHandle, SortKeys, SortLive, useSortable } from '@/components/ui/sortable'
import { keepKey, objectKey } from '@/lib/objectKeys'
import { Rows } from '@/components/ui/motion'
import { Eraser, Pencil, Plus } from 'lucide-react'
import type { AdminDaily, DailyOptionChoice, KnownLanguage } from '@/api/types'
import { OptionChoices, RemoveSource } from '@/components/settings/DailyChoices'
import { SourceFields } from '@/components/settings/SourceFields'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { emptyDraft } from '@/lib/dailySettings'
import { canonicalTag, matchTag } from '@/lib/langTags'
import type { DefaultState, Item } from './defaultState'
import { LanguagePicker } from './LanguagePicker'
import { OptionMulti, optionSummary } from './OptionMulti'
import { d } from './words'
import { CARD_EDGE } from '@/lib/density'
import { ScrollDown } from '@/components/ui/scroll-down'

const keyOf = (l: string) => l || 'rest'

// The sources of each language of the default, as one compact row for each language (its sources in order, as chips)
// and an edit panel for the one being changed. Nothing is held here but which panel is open and the languages added
// and not yet given a source: the state is the page's, so what the panel changes is in the page's bar of unsaved
// changes at once, and closing the panel keeps it there.
export function SourceRows({
  state,
  onChange,
  apis: allApis,
  providers,
  languages,
  spaces,
  known,
  disabled,
}: {
  state: DefaultState
  onChange: (patch: Partial<DefaultState>) => void
  apis: AdminDaily['apis']
  providers: AdminDaily['providers']
  languages: string[]
  spaces: { id: string; name: string }[]
  known: readonly KnownLanguage[]
  disabled?: boolean
}) {
  const { apis, options } = state
  // The panel that is open ('' is "all other languages"), and the languages added here that have no source yet.
  const [editing, setEditing] = useState<string | null>(null)
  const [added, setAdded] = useState<string[]>([])
  const [picking, setPicking] = useState(false)
  const langs = useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>([''])
    for (const l of [...languages, ...Object.keys(apis), ...added]) {
      const c = canonicalTag(l) ?? l
      if (c !== '' && !seen.has(c.toLowerCase())) {
        seen.add(c.toLowerCase())
        out.push(c)
      }
    }
    return [...out, '']
  }, [languages, apis, added])
  const nameOf = (id: string) => allApis.find((a) => a.id === id)?.name ?? id
  const labelOfLang = (l: string) => (l === '' ? d.defaultApiRest : (known.find((k) => k.tag === l)?.name ?? ''))
  const itemLabel = (i: Item) => (i.kind === 'api' ? nameOf(i.id) : i.kind === 'list' ? d.sourceLines : d.sourceSpace)
  const optsOf = (id: string) => providers.find((p) => p.id === id)?.options ?? []
  // A chip says what the source is and, for an interface with types to choose from, which of them.
  const chip = (i: Item) => {
    if (i.kind !== 'api') return itemLabel(i)
    const multi = optsOf(i.id).find((o) => o.kind === 'multi')
    if (!multi) return itemLabel(i)
    const picked = options[i.id]?.[multi.key] ?? []
    return d.sourceChip(itemLabel(i), picked.length === 0 ? d.choice.allTypes : optionSummary(multi, picked))
  }
  const setItems = (l: string, next: Item[]) =>
    // A language with no source is not a source: it is left out, so that nothing is changed by looking.
    onChange({ apis: Object.fromEntries(Object.entries({ ...apis, [l]: next }).filter(([, x]) => x.length > 0)) })

  return (
    <div className="grid min-w-0 gap-2" data-slot="daily-source-rows">
      <ul className="grid min-w-0 gap-2" aria-label={d.defaultTitle}>
        {langs.map((l) => {
          const items = apis[l] ?? []
          const label = labelOfLang(l)
          return (
            <li
              key={keyOf(l)}
              data-slot="daily-source-row"
              data-lang={l}
              className={`grid min-w-0 grid-cols-1 items-center gap-2 rounded-lg border p-3 @xl:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto] ${CARD_EDGE}`}
            >
              <div className="min-w-0 text-sm font-medium break-words">
                {label}
                {l !== '' && (
                  <span className={`font-mono text-xs text-muted-foreground ${label ? 'ml-1.5' : ''}`}>{l}</span>
                )}
              </div>
              {items.length > 0 ? (
                <ol className="flex min-w-0 flex-wrap items-center gap-1" data-slot="source-chips">
                  {items.map((it, i) => (
                    <li key={i} className="contents">
                      {i > 0 && (
                        <span aria-hidden="true" className="text-xs text-muted-foreground">
                          →
                        </span>
                      )}
                      <span
                        data-slot="source-chip"
                        className="max-w-full rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs break-words"
                      >
                        {chip(it)}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="min-w-0 text-xs break-words text-muted-foreground" data-slot="source-unset">
                  {l === '' ? d.sourceNone : d.sourceUnset}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                data-action="edit"
                aria-label={d.sourceEditFor(label ? `${label} ${l}`.trim() : l)}
                className="justify-self-start @xl:justify-self-end"
                onClick={() => setEditing(l)}
              >
                <Pencil aria-hidden="true" />
                {d.sourceEdit}
              </Button>
            </li>
          )
        })}
      </ul>
      <div className="grid min-w-0 gap-2" data-slot="source-add-language">
        <div>
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            aria-expanded={picking}
            onClick={() => setPicking((p) => !p)}
          >
            <Plus aria-hidden="true" />
            {d.sourceAddLanguage}
          </Button>
        </div>
        {picking && (
          <LanguagePicker
            id="daily-source-add-lang"
            known={known}
            taken={langs}
            disabled={disabled}
            onPick={(tag) => {
              const c = canonicalTag(tag) ?? tag
              setAdded((a) => (a.includes(c) ? a : [...a, c]))
              setPicking(false)
              setEditing(c)
            }}
          />
        )}
      </div>
      {editing !== null && (
        <Sheet open onOpenChange={(o) => !o && setEditing(null)}>
          <SheetContent
            side="right"
            data-slot="daily-source-panel"
            data-lang={editing}
            className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
          >
            <SheetHeader className="gap-1 p-4 pr-14">
              <SheetTitle className="text-base leading-snug">
                {d.sourcePanelTitle(editing === '' ? d.defaultApiRest : `${labelOfLang(editing)} ${editing}`.trim())}
              </SheetTitle>
              <SheetDescription>{d.sourcePanelHelp}</SheetDescription>
            </SheetHeader>
            <ScrollDown className="scroll-gutter grid min-h-0 min-w-0 flex-1 grid-cols-1 content-start gap-3 overscroll-contain p-4">
              <SourcePanel
                l={editing}
                items={apis[editing] ?? []}
                setItems={(next) => setItems(editing, next)}
                options={options}
                setOptions={(next) => onChange({ options: next })}
                allApis={allApis}
                providers={providers}
                spaces={spaces}
                disabled={disabled}
                itemLabel={itemLabel}
                nameOf={nameOf}
              />
            </ScrollDown>
          </SheetContent>
        </Sheet>
      )}
    </div>
  )
}

// What one language's sources are made of: the sources in order, what each one takes, and the way to add one.
function SourcePanel({
  l,
  items,
  setItems,
  options,
  setOptions,
  allApis,
  providers,
  spaces,
  disabled,
  itemLabel,
  nameOf,
}: {
  l: string
  items: Item[]
  setItems: (next: Item[]) => void
  options: DailyOptionChoice
  setOptions: (next: DailyOptionChoice) => void
  allApis: AdminDaily['apis']
  providers: AdminDaily['providers']
  spaces: { id: string; name: string }[]
  disabled?: boolean
  itemLabel: (i: Item) => string
  nameOf: (id: string) => string
}) {
  const setItem = (i: number, patch: Partial<Item>) =>
    setItems(items.map((x, at) => (at === i ? keepKey(x, { ...x, ...patch } as Item) : x)))
  const sorting = useSortable({
    ids: items.map(objectKey),
    enabled: !disabled && items.length > 1,
    handle: true,
    nameOf: (id) => {
      const it = items.find((x) => objectKey(x) === id)
      return it ? itemLabel(it) : ''
    },
    onChange: (seq) => setItems([...items].sort((a, b) => seq.indexOf(objectKey(a)) - seq.indexOf(objectKey(b)))),
  })
  const setChoice = (id: string, key: string, values: string[]) => {
    const out = { ...options }
    const next = { ...out[id] }
    if (values.length === 0) delete next[key]
    else next[key] = values
    if (Object.keys(next).length === 0) delete out[id]
    else out[id] = next
    setOptions(out)
  }
  // A list of only interfaces whose text is not in the readers' language: they get it in the source's own language.
  // A language's row: no listed interface has that language. The "all other languages" row: every one has only
  // some languages, so a reader of another one gets that text too.
  const apiOf = (it: Item) => (it.kind === 'api' ? allApis.find((a) => a.id === it.id) : undefined)
  const onlyOthers =
    items.length > 0 &&
    items.every((it) => {
      const a = apiOf(it)
      if (!a?.builtin) return false
      return l === '' ? true : matchTag(l, a.languages ?? [a.lang]) === null
    })
  const note = l === '' ? d.sourceOtherLanguages : d.sourceOtherLanguage
  return (
    <>
      {items.length === 0 && <p className="text-xs text-muted-foreground">{d.sourceNone}</p>}
      {onlyOthers && (
        <p className="text-xs text-muted-foreground" data-slot="source-other-language">
          {note(items.map((it) => (it.kind === 'api' ? nameOf(it.id) : '')).join(', '), items.length)}
        </p>
      )}
      <SortLive sorting={sorting} />
      {items.length > 0 && (
        <Rows as="ol" className="grid gap-2" data-slot="default-api-list" still={sorting.still}>
          {items.map((it, i) => {
            const known = it.kind === 'api' ? allApis.find((a) => a.id === it.id) : undefined
            const opts = it.kind === 'api' ? (providers.find((p) => p.id === it.id)?.options ?? []) : []
            const key = objectKey(it)
            return (
              <li
                key={key}
                {...sorting.itemProps(key)}
                data-api-item={it.kind === 'api' ? it.id : undefined}
                data-source-kind={it.kind}
                className={`relative grid min-w-0 gap-2 rounded-lg border p-2 ${CARD_EDGE}`}
              >
                <SortKeys sorting={sorting} id={key} />
                <div className="flex min-w-0 items-center gap-1.5">
                  <SortHandle sorting={sorting} id={key} />
                  <span className="min-w-0 flex-1 text-sm break-words">
                    {i + 1}. {itemLabel(it)}
                    {it.kind === 'api' && (!known || !known.enabled) && (
                      <span className="text-xs text-muted-foreground"> ({d.defaultApiOff})</span>
                    )}
                  </span>
                  <RemoveSource
                    name={itemLabel(it)}
                    disabled={disabled}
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
                      {it.space !== '' && !spaces.some((sp) => sp.id === it.space) && (
                        <option value={it.space}>{it.space}</option>
                      )}
                      {spaces.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.name}
                        </option>
                      ))}
                    </NativeSelect>
                    <SourceFields draft={it.draft} onChange={(draft) => setItem(i, { draft })} disabled={disabled} />
                  </div>
                )}
                {it.kind === 'api' &&
                  opts
                    .filter((o) => o.kind === 'multi')
                    .map((o) => (
                      <OptionMulti
                        key={o.key}
                        option={o}
                        chosen={options[it.id]?.[o.key]}
                        owner={`${l || 'rest'}-${it.id}`}
                        disabled={disabled}
                        onChange={(values) => setChoice(it.id, o.key, values)}
                      />
                    ))}
                {it.kind === 'api' && opts.some((o) => o.kind === 'path') && (
                  <OptionChoices
                    options={opts.filter((o) => o.kind === 'path')}
                    chosen={options[it.id]}
                    owner={`${l || 'rest'}-${it.id}`}
                    words={d.choice}
                    disabled={disabled}
                    onChange={(next) => {
                      const out = { ...options }
                      if (Object.keys(next).length === 0) delete out[it.id]
                      else out[it.id] = next
                      setOptions(out)
                    }}
                  />
                )}
              </li>
            )
          })}
        </Rows>
      )}
      <NativeSelect
        id={`daily-default-api-${l || 'rest'}`}
        aria-label={d.defaultApiAdd}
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
                {nameOf(a.id)}
                {a.enabled ? '' : ` (${d.enabledOff})`}
              </option>
            ))}
        </optgroup>
        {!items.some((x) => x.kind === 'list') && <option value="@list">{d.sourceLines}</option>}
        <option value="@space">{d.sourceSpace}</option>
      </NativeSelect>
      <div>
        <Button
          type="button"
          variant="ghost"
          data-action="clear-language"
          disabled={disabled || items.length === 0}
          onClick={() => setItems([])}
        >
          <Eraser aria-hidden="true" />
          {l === '' ? d.sourceClearRest : d.sourceClearLanguage}
        </Button>
      </div>
    </>
  )
}
