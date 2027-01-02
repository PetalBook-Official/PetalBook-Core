import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { tt } from '@/i18n/tenants'
import { OpenRowsProvider } from '../SettingsPanel'
import { BLOCK, Fold } from './Folds'
import { arrange, SITE_TABS, type FoldId, type Group } from './places'

const ts = tt.settings

// The order of the keys, as the site's tabs list them.
const RANK = new Map(
  Object.values(SITE_TABS)
    .flatMap((groups) => Object.values(groups!).flat())
    .map((key, i) => [key!, i]),
)
const rank = (key: string) => RANK.get(key) ?? RANK.size

// A group that is a form of its own, drawn where the group's lines would be.
export interface FoldForm {
  // The settings it edits, and the ids its parts have in the page's draft.
  keys: readonly string[]
  ids: readonly string[]
  // The line of one of its keys, where an address asks for it.
  rowOf?: (key: string) => string | undefined
  node: ReactNode
}

// The key the address asks for (`?setting=`). It is taken out of the address at once and kept here, for the lines that
// are not read yet.
export function useAskedSetting(): string | null {
  const [search, setSearch] = useSearchParams()
  const asked = search.get('setting')
  const [kept, setKept] = useState(asked)
  if (asked !== null && asked !== kept) setKept(asked)
  useEffect(() => {
    if (asked === null) return
    const next = new URLSearchParams(search)
    next.delete('setting')
    setSearch(next, { replace: true })
  }, [asked, search, setSearch])
  return asked ?? kept
}

// The lines of a settings tab: all of them, or on a long page what is changed often in a block at the top and the rest
// behind a line for each group (`arrange`).
export function Arranged<T extends { key: string }>({
  items,
  groupOf,
  rowId,
  ruleId,
  row,
  forms = {},
  asked,
  openRow,
}: {
  items: readonly T[]
  groupOf: (key: string) => Group | undefined
  rowId: (item: T) => string
  ruleId?: (item: T) => string
  row: (item: T) => ReactNode
  forms?: Partial<Record<FoldId, FoldForm>>
  asked: string | null
  // The id of the line to open at once.
  openRow?: string
}) {
  const sorted = [...items].sort((a, b) => rank(a.key) - rank(b.key))
  const counts = Object.fromEntries(Object.entries(forms).map(([id, f]) => [id, f.keys.length]))
  const { shown, folds } = arrange(sorted, (it) => groupOf(it.key), counts)
  return (
    <OpenRowsProvider
      single
      asked={
        (asked &&
          Object.values(forms)
            .map((f) => f.rowOf?.(asked))
            .find(Boolean)) ||
        openRow
      }
    >
      <div className="@container grid max-w-2xl gap-4">
        {shown.length > 0 && <ul className={BLOCK}>{shown.map(row)}</ul>}
        {folds.length > 0 && (
          <ul className={BLOCK}>
            {folds.map(({ id, items: own }) => {
              const form = forms[id]
              return (
                <Fold
                  key={id}
                  id={id}
                  name={ts.folds[id]}
                  keys={[...own.map((it) => it.key), ...(form?.keys ?? [])]}
                  ids={[...own.flatMap((it) => [rowId(it), ...(ruleId ? [ruleId(it)] : [])]), ...(form?.ids ?? [])]}
                  asked={asked}
                >
                  {own.length > 0 && <ul>{own.map(row)}</ul>}
                  {form?.node}
                </Fold>
              )
            })}
          </ul>
        )}
      </div>
    </OpenRowsProvider>
  )
}
