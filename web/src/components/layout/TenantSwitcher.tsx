import { useState } from 'react'
import { Building2, House, Lock, ShieldCheck } from 'lucide-react'
import { OrgLogo } from '@/components/people/Avatar'
import { t } from '@/i18n'
import { useNavigate } from 'react-router'
import { useOrgConsole } from '@/components/admin/useOrgConsole'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'
import { useTenant, type Place } from './TenantProvider'
import { Rows } from '@/components/ui/motion'

// Past this many places the list has a search box, which only filters it.
export const SEARCH_FROM = 8

// The organization's logo, else the organization's icon; the personal home keeps its house.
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
// An icon, with its words for a screen reader and as a title, so the organization's name keeps the room.
export const Locked = () => (
  <span
    className="flex shrink-0 items-center text-muted-foreground"
    data-slot="place-lock"
    title={t.tenantSwitcher.locked}
  >
    <Lock className="size-3.5" aria-hidden />
    <span className="sr-only">{t.tenantSwitcher.locked}</span>
  </span>
)
export const asksSomething = (p: Place) => p.verify !== undefined && p.verify.code !== 'emergency_scope'

// The organizations group of the switcher's menu: the personal home and the organizations the person is in, as menu
// radio items (so the arrow keys reach them), a search box that filters them once there are many, and the way to the
// console of the one the person is in when they administer it. Choosing one closes the menu; a place that asks for a
// verification opens that step (TenantProvider).
export function OrgSection({ row }: { row: string }) {
  const { current, places, switchTo } = useTenant()
  const navigate = useNavigate()
  const orgConsole = useOrgConsole()
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const shown = q ? places.filter((p) => p.name.toLocaleLowerCase().includes(q) || p.slug.includes(q)) : places
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{t.tenantSwitcher.sectionTitle}</DropdownMenuLabel>
      {places.length > SEARCH_FROM && (
        <input
          type="search"
          data-ghost-text=""
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // The menu finds an item by the letters typed; here they are the search's.
          onKeyDown={(e) => {
            if (e.key !== 'Escape' && e.key !== 'ArrowDown' && e.key !== 'Tab') e.stopPropagation()
          }}
          placeholder={t.tenantSwitcher.search}
          aria-label={t.tenantSwitcher.search}
          data-slot="place-search"
          className="mb-1 h-9 w-full rounded-md border border-input bg-background px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-md:pointer-fine:h-11 md:text-sm"
        />
      )}
      <div className="max-h-[min(14rem,35dvh)] overflow-y-auto">
        <DropdownMenuRadioGroup value={current} onValueChange={(v) => switchTo(String(v))}>
          <Rows as="div">
            {shown.map((p) => (
              <DropdownMenuRadioItem key={p.id} value={p.id} closeOnClick title={p.name} className={row} data-place>
                <Mark place={p} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.home && <span className="shrink-0 text-xs text-muted-foreground">{t.tenantSwitcher.homeNote}</span>}
                {asksSomething(p) && <Locked />}
              </DropdownMenuRadioItem>
            ))}
          </Rows>
        </DropdownMenuRadioGroup>
        {shown.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t.tenantSwitcher.noMatch}</p>}
      </div>
      {orgConsole && (
        <DropdownMenuItem className={row} onClick={() => navigate(orgConsole)}>
          <ShieldCheck />
          {t.tenantSwitcher.manage}
        </DropdownMenuItem>
      )}
    </DropdownMenuGroup>
  )
}
