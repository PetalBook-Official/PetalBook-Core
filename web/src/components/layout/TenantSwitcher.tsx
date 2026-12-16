import { useState } from 'react'
import { Building2, Check, House, Lock } from 'lucide-react'
import { OrgLogo } from '@/components/people/Avatar'
import { t } from '@/i18n'
import { cn } from 'cn'
import type { Place } from './TenantProvider'

// Past this many places the list has a search box.
export const SEARCH_FROM = 8

// The organisation's logo, else the organisation's icon; the personal home keeps its house.
export const Mark = ({ place }: { place: Place }) =>
  place.home ? (
    <House className="size-4 shrink-0" />
  ) : place.logo ? (
    <OrgLogo logo={place.logo} name={place.name} size={20} />
  ) : (
    <Building2 className="size-4 shrink-0" />
  )

// An organization that asks more of the session than it has proved (its single sign-on, a passkey): a lock, and
// "Verification needed". Choosing it opens the verification step (TenantProvider), not the organization.
export const Locked = () => (
  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground" data-slot="place-lock">
    <Lock className="size-3.5" aria-hidden />
    {t.tenantSwitcher.locked}
  </span>
)
export const asksSomething = (p: Place) => p.verify !== undefined && p.verify.code !== 'emergency_scope'

// The list of places, with a search box once there are many. 44px rows on a phone (a name that is too long for the row
// goes on to a second line there); `compact` is the same list in a popover on a larger screen, where a name is cut
// short and the whole of it is in the row's title.
export function PlaceList({
  places,
  current,
  onPick,
  compact = false,
}: {
  places: Place[]
  current: string
  onPick: (id: string) => void
  compact?: boolean
}) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const shown = q ? places.filter((p) => p.name.toLocaleLowerCase().includes(q) || p.slug.includes(q)) : places
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-2', compact ? 'p-1' : 'px-4 pb-4')}>
      {places.length > SEARCH_FROM && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.tenantSwitcher.search}
          aria-label={t.tenantSwitcher.search}
          className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9 md:text-sm"
        />
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label={t.tenantSwitcher.title}>
        {shown.map((p) => (
          <li key={p.id} role="option" aria-selected={p.id === current}>
            <button
              type="button"
              onClick={() => onPick(p.id)}
              title={p.name}
              className={cn(
                'flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-3 py-1.5 text-left text-base outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 md:min-h-9 md:text-sm',
                p.id === current && 'font-medium',
              )}
            >
              <Mark place={p} />
              <span className={cn('min-w-0 flex-1', compact ? 'truncate' : 'break-words')}>{p.name}</span>
              {p.home && <span className="shrink-0 text-xs text-muted-foreground">{t.tenantSwitcher.homeNote}</span>}
              {asksSomething(p) && <Locked />}
              {p.id === current && <Check className="size-4 shrink-0" aria-label={t.tenantSwitcher.current} />}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-4 text-sm text-muted-foreground">{t.tenantSwitcher.noMatch}</li>}
      </ul>
    </div>
  )
}
