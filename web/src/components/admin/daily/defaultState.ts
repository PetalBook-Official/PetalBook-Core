import type { DailyDefault, DailyOptionChoice, DailySettings, DailySource, DailySourceItem } from '@/api/types'
import {
  draftsFrom,
  draftToSource,
  emptyDraft,
  settingsFrom,
  sourceToDraft,
  type Drafts,
  type SourceDraft,
} from '@/lib/dailySettings'
import { d } from './words'

// One source in the list of a language of the default (see DailyDefault).
export type Item = { kind: 'api'; id: string } | { kind: 'list' } | { kind: 'space'; space: string; draft: SourceDraft }

export type DefaultKind = 'none' | 'list' | 'space' | 'api'

// The default as the editor holds it, whatever kind it was saved as: the kind picked, the sources of each language (the
// `api` kind, which is also what a list of several kinds is), the choices of the built-in interfaces, and the pages of a
// space with the source of each language (the `space` kind).
export interface DefaultState {
  kind: DefaultKind
  apis: Record<string, Item[]>
  options: DailyOptionChoice
  space: string
  drafts: Drafts
}

// The lists of the default as the editor holds them: whatever the kind it was saved as.
function itemsOf(def: DailyDefault): Record<string, Item[]> {
  if (def?.kind === 'api')
    return Object.fromEntries(
      Object.entries(def.apis).map(([l, ids]) => [l, ids.map((id): Item => ({ kind: 'api', id }))]),
    )
  if (def?.kind !== 'sources') return {}
  return Object.fromEntries(
    Object.entries(def.sources).map(([l, list]) => [
      l,
      list.map((src): Item => {
        if (src.kind === 'list') return { kind: 'list' }
        if (src.kind === 'space')
          return {
            kind: 'space',
            space: src.space,
            draft: sourceToDraft(src.source as DailySource) ?? { ...emptyDraft() },
          }
        return { kind: 'api', id: src.id }
      }),
    ]),
  )
}
function optionsOfItems(def: DailyDefault): DailyOptionChoice {
  const out: DailyOptionChoice = {}
  if (def?.kind === 'sources')
    for (const list of Object.values(def.sources))
      for (const src of list) if (src.kind === 'api' && src.options) out[src.id] = structuredClone(src.options)
  return out
}

export function stateOfDefault(def: DailyDefault): DefaultState {
  return {
    kind: def === null ? 'none' : def.kind === 'sources' ? 'api' : def.kind,
    apis: itemsOf(def),
    options: def?.kind === 'api' ? structuredClone(def.options ?? {}) : optionsOfItems(def),
    space: def?.kind === 'space' ? def.space : '',
    drafts: def?.kind === 'space' ? draftsFrom(def.source) : {},
  }
}

// What the state comes to as a default to send, or what is missing from it (in the words of the page).
export type Built = { value: DailyDefault } | { error: string }

export function buildDefault(s: DefaultState): Built {
  let value: DailyDefault = null
  if (s.kind === 'list') value = { kind: 'list' }
  if (s.kind === 'api') {
    const chosen = Object.fromEntries(Object.entries(s.apis).filter(([, items]) => items.length > 0))
    if (Object.keys(chosen).length === 0) return { error: d.defaultApiIncomplete }
    const all = Object.values(chosen).flat()
    if (all.some((i) => i.kind === 'space' && (i.space === '' || i.draft.value === '')))
      return { error: d.defaultSpaceIncomplete }
    if (all.every((i) => i.kind === 'api')) {
      // Interfaces only: a default of kind `api`.
      const used = new Set(all.map((i) => (i.kind === 'api' ? i.id : '')))
      const kept = Object.fromEntries(Object.entries(s.options).filter(([id]) => used.has(id)))
      value = {
        kind: 'api',
        apis: Object.fromEntries(
          Object.entries(chosen).map(([l, items]) => [l, items.map((i) => (i.kind === 'api' ? i.id : ''))]),
        ),
        ...(Object.keys(kept).length > 0 ? { options: kept } : {}),
      }
    } else {
      value = {
        kind: 'sources',
        sources: Object.fromEntries(
          Object.entries(chosen).map(([l, items]) => [
            l,
            items.map((i): DailySourceItem => {
              if (i.kind === 'list') return { kind: 'list' }
              if (i.kind === 'space')
                return { kind: 'space', space: i.space, source: draftToSource(i.draft) as DailySettings }
              return { kind: 'api', id: i.id, ...(s.options[i.id] ? { options: s.options[i.id] } : {}) }
            }),
          ]),
        ),
      }
    }
  }
  if (s.kind === 'space') {
    const source = settingsFrom(
      Object.fromEntries(Object.entries(s.drafts).map(([k, v]) => [k, { ...v, mode: 'own' as const }])),
    )
    if (s.space === '' || !source) return { error: d.defaultSpaceIncomplete }
    value = { kind: 'space', space: s.space, source: source as DailySettings }
  }
  return { value }
}

// Whether two states come to the same default: what is held but not sent (a language with no source, the choices of an
// interface that was taken out, the sources of another kind) is no change.
export const sameDefault = (a: DefaultState, b: DefaultState) =>
  JSON.stringify(buildDefault(a)) === JSON.stringify(buildDefault(b))
