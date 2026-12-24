import type { TargetLeftover } from '@/api/types'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { tst } from '@/i18n/storageTarget'
import { CARD_EDGE } from '@/lib/density'

// The repositories that failed creations and moves left at a storage target, an organization's or the site's: what each
// was for, and whether a later try uses it or somebody has to delete it on GitHub.
export function TargetLeftovers({ targets }: { targets: ({ leftovers?: TargetLeftover[] } | null)[] }) {
  const items = targets.flatMap((x) => x?.leftovers ?? [])
  const list = useLongList(items, (l) => l.fullName, { first: 10, step: 20 })
  if (items.length === 0) return null
  return (
    <SettingsSection title={tst.leftovers} description={tst.leftoversHelp}>
      {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={tst.leftoversSearch} />}
      <ul className="grid grid-cols-1 gap-3" data-slot="target-leftovers">
        {list.shown.map((l) => (
          <li key={l.fullName} className={`min-w-0 rounded-md bg-muted/40 p-3 text-sm ${CARD_EDGE}`}>
            <span className="min-w-0 font-medium break-all">{l.fullName}</span>
            <span className="ml-2 text-xs text-muted-foreground">{tst.leftoverRole[l.role] ?? ''}</span>
            <p className="mt-1 text-xs text-muted-foreground">{l.byHand ? tst.leftoverByHand : tst.leftoverAgain}</p>
          </li>
        ))}
      </ul>
      <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
    </SettingsSection>
  )
}
