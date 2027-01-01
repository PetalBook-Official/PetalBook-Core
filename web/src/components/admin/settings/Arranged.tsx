import { useEffect, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { tt } from '@/i18n/tenants'
import { OpenRowsProvider } from '../SettingsPanel'
import { BLOCK, Fold } from './Folds'
import { SITE_TABS, type FoldId, type Group } from './places'

const ts = tt.settings

// The most lines of the block at the top.
const FIRST_MOST = 6

// The groups in the order they are drawn.
const FOLDS: readonly FoldId[] = [
  'people',
  'admin',
  'accounts',
  'features',
  'quota',
  'rules',
  'files',
  'connections',
  'cache',
  'protection',
  'apps',
  'thirdParty',
  'captcha',
  'scope',
  'retention',
  'perKind',
  'more',
]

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
  node: ReactNode
}

// The key the address asks for (`?setting=`). It is taken out of the address once the lines are drawn.
export function useAskedSetting(): string | null {
  const [search, setSearch] = useSearchParams()
  const asked = search.get('setting')
  useEffect(() => {
    if (asked === null) return
    const next = new URLSearchParams(search)
    next.delete('setting')
    setSearch(next, { replace: true })
  }, [asked, search, setSearch])
  return asked
}

// The lines of a settings tab: what is asked for most in a block at the top, the rest behind a line for each group. A
// group of one line is that line. A key that has no group of its own is under "more".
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
  const first = sorted.filter((it) => groupOf(it.key) === 'first')
  const grouped = new Map<FoldId, T[]>()
  for (const it of sorted) {
    const g = groupOf(it.key) ?? 'more'
    if (g === 'first') continue
    grouped.set(g, [...(grouped.get(g) ?? []), it])
  }
  // A group of one line is that line: in the block at the top if there is room, else under "more".
  for (const g of FOLDS) {
    const own = grouped.get(g)
    if (g === 'more' || forms[g] || own?.length !== 1) continue
    grouped.delete(g)
    if (first.length < FIRST_MOST) first.push(own[0]!)
    else grouped.set('more', [...(grouped.get('more') ?? []), own[0]!])
  }
  const folds = FOLDS.filter((g) => grouped.has(g) || forms[g])
  const lone = (g: FoldId) => g === 'more' && !forms[g] && grouped.get(g)?.length === 1
  return (
    <OpenRowsProvider single asked={openRow}>
      <div className="@container grid max-w-2xl gap-4">
        {first.length > 0 && <ul className={BLOCK}>{first.map(row)}</ul>}
        {folds.length > 0 && (
          <ul className={BLOCK}>
            {folds.map((g) => {
              const own = grouped.get(g) ?? []
              const form = forms[g]
              if (lone(g)) return row(own[0]!)
              return (
                <Fold
                  key={g}
                  id={g}
                  name={ts.folds[g]}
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
