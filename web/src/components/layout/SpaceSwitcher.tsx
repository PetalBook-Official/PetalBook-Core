import { useState } from 'react'
import { Logo } from '@/components/brand/Logo'
import { NavLink, useNavigate } from 'react-router'
import { ChevronsUpDown } from 'lucide-react'
import { rememberSpace, syncOf, useActiveSpace, useRenameSpace, useSession } from '@/api/hooks'
import { can as canDo } from '@/lib/access'
import { can } from '@/lib/permissions'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { ts } from '@/i18n/storage'
import { settingsPath } from '@/components/settings/sections'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { useOpenSettings, type SettingsState } from '@/components/settings/useSettings'
import { NameDialog } from './NameDialog'
import { isLocalMulti } from '@/lib/localSpaces'
import type { SpaceInfo } from '@/api/types'
import { NewLocalSpaceDialog } from './NewLocalSpaceDialog'
import { NewSpaceDialog } from './NewSpaceDialog'
import { RemoveSpaceDialog } from './RemoveSpaceDialog'
import { SyncIndicator } from './SyncIndicator'
import { viewAsId } from '@/lib/viewAs'

// Accounts mode, and the engine of several local spaces: the space in use, the others to switch to, and making,
// renaming or (local only) removing one. The space is in the address, so switching is navigating.
export function SpaceSwitcher() {
  const { id, spaces } = useActiveSpace()
  const navigate = useNavigate()
  const openSettings = useOpenSettings()
  const rename = useRenameSpace()
  const [dialog, setDialog] = useState<'new' | 'rename' | 'remove' | null>(null)
  const current = spaces.find((s) => s.id === id)
  const session = useSession().data
  const local = isLocalMulti(session)
  // A viewer, or anyone without the key, makes no space (the server refuses it). The one person of a local engine may.
  const canCreate = local || canDo(session?.user, 'tenant.spaces.create')
  // A finger needs more room than a pointer.
  const row = local ? 'pointer-coarse:min-h-11' : undefined

  return (
    <>
      <div className="flex items-center gap-1">
        <NavLink
          to={id ? spaceUrls(id).home() : '/'}
          className="flex shrink-0 items-center px-1 pt-0.5"
          aria-label={t.nav.home}
        >
          <Logo />
        </NavLink>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t.fmt.labelled(t.spaces.switcher, current?.name ?? '')}
            className="flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-1 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <SpaceMark icon={current?.icon} />
            <span className="truncate">{current?.name ?? t.appName}</span>
            <ProblemDot />
            <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            <DropdownMenuRadioGroup value={id ?? ''} onValueChange={(v) => navigate(spaceUrls(String(v)).home())}>
              {spaces.map((s) => (
                <DropdownMenuRadioItem key={s.id} value={s.id} className={row}>
                  <SpaceMark icon={s.icon} className="size-4" />
                  <span className="truncate">{s.name}</span>
                  {s.personal && <span className="text-xs text-muted-foreground">{t.spaces.personal}</span>}
                  {(s.storage?.cache === 'archived' || s.storage?.cache === 'restoring') && (
                    <span className="rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
                      {ts.restoring.archivedHint}
                    </span>
                  )}
                  {s.disabled && (
                    <span className="rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
                      {t.spaces.disabledMark}
                    </span>
                  )}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {/* A view as a person makes nothing, and its settings are not the person's to show (lib/viewAs). */}
            {viewAsId() === null && (
              <>
                <DropdownMenuSeparator />
                {canCreate && (
                  <DropdownMenuItem className={row} onClick={() => setDialog('new')}>
                    {t.spaces.new}
                  </DropdownMenuItem>
                )}
                {/* Renaming is for whoever may manage the space. */}
                <DropdownMenuItem
                  className={row}
                  disabled={!can(current, 'manage')}
                  onClick={() => setDialog('rename')}
                >
                  {t.spaces.rename}
                </DropdownMenuItem>
                {local && (
                  <DropdownMenuItem className={row} disabled={!current} onClick={() => setDialog('remove')}>
                    {t.spaces.removeFromApp}
                  </DropdownMenuItem>
                )}
                {/* Everyone sees the settings (the members, at least); what they may change there depends on the permissions. */}
                <DropdownMenuItem className={row} disabled={!current} onClick={() => id && openSettings('general')}>
                  {t.spaces.settings}
                  <ProblemDot className="ml-auto" />
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {id && <SyncIndicator space={id} sync={syncOf(current)} />}
      </div>
      {local ? (
        <NewLocalSpaceDialog
          open={dialog === 'new'}
          onOpenChange={(o) => !o && setDialog(null)}
          onCreated={(space) => navigate(spaceUrls(space.id).home())}
        />
      ) : (
        <NewSpaceDialog
          open={dialog === 'new'}
          onOpenChange={(o) => !o && setDialog(null)}
          onCreated={(space, then) => {
            const home = spaceUrls(space.id).home()
            if (!then?.openSync) return navigate(home)
            // Made on this server: the address is given in the new space's sync settings.
            rememberSpace(space.id)
            navigate(settingsPath('sync'), { state: { from: home } satisfies SettingsState })
          }}
        />
      )}
      <RemoveSpaceDialog
        space={dialog === 'remove' && current ? current : null}
        onOpenChange={(o) => !o && setDialog(null)}
        onRemoved={(gone: SpaceInfo) => {
          // The space in use is gone: `/` goes to the one left, or to the page that asks for a first one.
          if (gone.id === id) navigate('/', { replace: true })
        }}
      />
      <NameDialog
        open={dialog === 'rename'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.spaces.renameTitle}
        initial={current?.name ?? ''}
        submitLabel={t.spaces.save}
        onSubmit={async (name) => {
          if (current && name !== current.name) await rename.mutateAsync({ id: current.id, name })
        }}
      />
    </>
  )
}
