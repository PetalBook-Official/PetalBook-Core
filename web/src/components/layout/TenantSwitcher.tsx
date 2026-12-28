import { useState } from 'react'
import { ArrowLeft, Building2, ChevronRight, House, Lock, ShieldCheck } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useOrgConsole } from '@/components/admin/useOrgConsole'
import { OrgLogo } from '@/components/people/Avatar'
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { t } from '@/i18n'
import { cn } from 'cn'
import { inSearch, ROW, ScrollList, SEARCH, Words } from './menuParts'
import { useTenant, type Place } from './TenantProvider'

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

// The square of the space menu: the organization's logo, else the first letter of its name; the home's house.
const PlaceTile = ({ place }: { place: Place }) =>
  place.home ? (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
      <House />
    </span>
  ) : (
    <OrgLogo logo={place.logo} name={place.name} size={28} letter />
  )

// An organization that asks more of the session than it has proved (its single sign-on, a passkey): a lock, and
// "Verification needed". Choosing it opens the verification step (TenantProvider), not the organization.
// An icon, with its words for a screen reader and as a title, so the organization's name keeps the room. `said`: the
// words already stand beside it.
export const Locked = ({ said = false }: { said?: boolean }) => (
  <span
    className="flex shrink-0 items-center text-muted-foreground"
    data-slot="place-lock"
    title={t.tenantSwitcher.locked}
  >
    <Lock className="size-3.5" aria-hidden />
    {!said && <span className="sr-only">{t.tenantSwitcher.locked}</span>}
  </span>
)
export const asksSomething = (p: Place) => p.verify !== undefined && p.verify.code !== 'emergency_scope'

// The organization the app acts in, at the head of the space menu: it leads to the step that switches.
export function OrgRow({ onOpen }: { onOpen: (byKey: boolean) => void }) {
  const { current, places } = useTenant()
  const here = places.find((p) => p.id === current) ?? places[0]
  if (!here) return null
  const locked = asksSomething(here)
  return (
    <DropdownMenuItem
      closeOnClick={false}
      data-slot="space-org"
      aria-label={t.fmt.labeled(t.tenantSwitcher.title, here.name)}
      className={ROW}
      // A click with no press of a pointer counted is Enter or Space.
      onClick={(e) => onOpen(e.detail === 0)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight') return
        e.preventDefault()
        onOpen(true)
      }}
    >
      <PlaceTile place={here} />
      <Words name={here.name} note={here.home ? t.tenantSwitcher.homeNote : t.tenantSwitcher.kind} />
      {locked && <Locked />}
      <ChevronRight className="text-muted-foreground" />
    </DropdownMenuItem>
  )
}

// The second step of the space menu: the personal home and the organizations the person is in, as menu radio items (so
// the arrow keys reach them), a search box that filters them once there are many, and the way to the console of the one
// the person is in when they administer it. Choosing one closes the menu; a place that asks for a verification opens
// that step (TenantProvider).
export function OrgStep({ onBack }: { onBack: (byKey: boolean) => void }) {
  const { current, places, switchTo } = useTenant()
  const navigate = useNavigate()
  const orgConsole = useOrgConsole()
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const shown = q ? places.filter((p) => p.name.toLocaleLowerCase().includes(q) || p.slug.includes(q)) : places
  const here = places.find((p) => p.id === current)
  const note = (p: Place) =>
    p.home
      ? t.tenantSwitcher.homeNote
      : asksSomething(p)
        ? t.tenantSwitcher.locked
        : p.id === current && orgConsole
          ? t.tenantSwitcher.youAdminister
          : undefined
  return (
    <div
      data-slot="org-step"
      className="flex min-h-0 shrink! flex-col *:shrink-0"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft') return
        e.preventDefault()
        onBack(true)
      }}
    >
      <DropdownMenuItem
        closeOnClick={false}
        data-slot="org-back"
        aria-label={t.fmt.labeled(t.nav.back, t.tenantSwitcher.title)}
        className={cn(ROW, 'font-semibold')}
        onClick={(e) => onBack(e.detail === 0)}
      >
        <span className="flex size-7 shrink-0 items-center justify-center">
          <ArrowLeft />
        </span>
        {t.tenantSwitcher.title}
      </DropdownMenuItem>
      {places.length > SEARCH_FROM && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={inSearch}
          placeholder={t.tenantSwitcher.searchCount(places.filter((p) => !p.home).length)}
          aria-label={t.tenantSwitcher.search}
          tabIndex={-1}
          data-slot="place-search"
          className={SEARCH}
        />
      )}
      <ScrollList role="group" aria-label={t.tenantSwitcher.sectionTitle} gives={places.length > 2}>
        <DropdownMenuRadioGroup value={current} onValueChange={(v) => switchTo(String(v))}>
          <Rows as="div">
            {shown.map((p) => (
              <DropdownMenuRadioItem
                key={p.id}
                value={p.id}
                tone="accent"
                closeOnClick
                title={p.name}
                className={ROW}
                data-place
              >
                <PlaceTile place={p} />
                <Words name={p.name} note={note(p)} />
                {asksSomething(p) && <Locked said={!p.home} />}
              </DropdownMenuRadioItem>
            ))}
          </Rows>
        </DropdownMenuRadioGroup>
        {shown.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t.tenantSwitcher.noMatch}</p>}
      </ScrollList>
      {orgConsole && here && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem className={ROW} onClick={() => navigate(orgConsole)} data-action="manage">
            <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
              <ShieldCheck />
            </span>
            <span className="min-w-0 truncate">{t.tenantSwitcher.manageNamed(here.name)}</span>
          </DropdownMenuItem>
        </>
      )}
    </div>
  )
}
