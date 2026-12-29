import { NavLink } from 'react-router'
import { ChevronsUpDown } from 'lucide-react'
import { syncOf, useActiveSpace } from '@/api/hooks'
import { Logo } from '@/components/brand/Logo'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { t } from '@/i18n'
import { tpl } from '@/i18n/places'
import { inLocalPlace } from '@/lib/shell'
import { spaceUrls } from '@/lib/urls'
import { SpaceMenu } from './SpaceMenu'
import { SyncIndicator } from './SyncIndicator'
import { useTenant } from './TenantProvider'

// Accounts mode, and the engine of several local spaces: the space in use, the others to switch to, and making,
// renaming or (local only) removing one. The space is in the address, so switching is navigating.
export function SpaceSwitcher() {
  const { id, spaces } = useActiveSpace()
  const { current: place, places } = useTenant()
  const orgs = places.length >= 2
  const here = places.find((p) => p.id === place) ?? places[0]
  const current = spaces.find((s) => s.id === id)
  // What stands above the space's name: the organization, or that these pages are on this device alone.
  const above = orgs ? here?.name : inLocalPlace() ? tpl.onlyHere : undefined

  return (
    <div className="flex items-center gap-1">
      <NavLink
        to={id ? spaceUrls(id).home() : '/'}
        className="flex shrink-0 items-center px-1 max-md:pt-0.5"
        aria-label={t.nav.home}
        data-slot="switcher-logo"
      >
        <Logo />
      </NavLink>
      <SpaceMenu
        trigger={{
          slot: 'switcher',
          className:
            'relative flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-1 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 touch-hit-y',
          children: (
            <>
              <SpaceMark icon={current?.icon} />
              <span className="flex min-w-0 flex-col leading-tight">
                {above && (
                  <span
                    className="truncate text-xs font-normal text-muted-foreground"
                    data-slot={orgs ? 'switcher-org' : 'switcher-place'}
                  >
                    {above}
                  </span>
                )}
                {/* Alone it has the line of the top bar's title, so the two stand level. */}
                <span className={`truncate ${above ? '' : 'md:leading-5'}`}>{current?.name ?? t.appName}</span>
              </span>
              <ProblemDot />
              <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
            </>
          ),
        }}
      />
      {id && <SyncIndicator space={id} sync={syncOf(current)} />}
    </div>
  )
}
