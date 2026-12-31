import { useEffect, useRef, type ReactNode } from 'react'
import { matchPath, useNavigate } from 'react-router'
import { useActiveSpace, useRenameSpace, useSession } from '@/api/hooks'
import { useInvitesTo } from '@/api/spaceInvites'
import type { SpaceInfo } from '@/api/types'
import { SpaceInviteDialog } from '@/components/people/SpaceAddDialog'
import { settingsPath } from '@/components/settings/sections'
import { useOpenSettings, type SettingsState } from '@/components/settings/useSettings'
import { can as canDo } from '@/lib/access'
import { hasFolders, isLocalMulti } from '@/lib/localSpaces'
import { parseAddress } from '@/lib/orgAddress'
import { can } from '@/lib/permissions'
import { spaceUrls } from '@/lib/urls'
import { viewAsId } from '@/lib/viewAs'
import { t } from '@/i18n'
import { tmo } from '@/i18n/moderation'
import { spaceSettingsItem } from '@/i18n/menuWords'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { reportableSpace, useReportAvailable } from '@/components/moderation/useReportAvailable'
import { NameDialog } from './NameDialog'
import { NewLocalSpaceDialog } from './NewLocalSpaceDialog'
import { NewSpaceDialog } from './NewSpaceDialog'
import { RemoveSpaceDialog } from './RemoveSpaceDialog'
import { useKeepHere } from './useKeepHere'
import { useSpaceState } from './useSpaceState'

export interface SpaceAction {
  key: 'new' | 'rename' | 'remove' | 'settings' | 'keep' | 'report' | 'invite'
  label: string
  // It is switched on or off, rather than done.
  checked?: boolean
  disabled?: boolean
  run: () => void
}

// What can be done with spaces beside opening one: making one, and renaming, removing (local only), setting up and reporting the one
// in use. The space menu and the phone's "Me" offer them; `dialogs` is what they open, to be drawn beside. `invite`,
// apart, is adding people to the space in use, for whoever may (the menu offers it in the place of renaming).
export function useSpaceActions({ beforeAsk }: { beforeAsk?: () => void } = {}): {
  actions: SpaceAction[]
  invite?: SpaceAction
  dialogs: ReactNode
} {
  const navigate = useNavigate()
  const openSettings = useOpenSettings()
  const rename = useRenameSpace()
  const session = useSession().data
  const { id, spaces } = useActiveSpace()
  const current = spaces.find((s) => s.id === id)
  const local = isLocalMulti(session)
  const [dialog, setDialog, close] = useSpaceState<'new' | 'rename' | 'remove' | 'report' | 'invite'>()
  const keep = useKeepHere(current, beforeAsk)
  // As the settings' list of members says it: invited from the personal home, else added.
  const invites = useInvitesTo(current ?? { personal: true, role: '' })
  const reportable = useReportAvailable() && reportableSpace(current)
  // For an answer that comes late, on a page with no space in its address: the space shown here, none once what offered
  // the actions has left the screen.
  const shown = useRef<string | null>(null)
  useEffect(() => {
    shown.current = id
    return () => void (shown.current = null)
  }, [id])
  // A view as a person makes nothing, and its settings are not the person's to show (lib/viewAs).
  if (viewAsId() !== null) return { actions: [], dialogs: null }

  const actions: SpaceAction[] = [
    // A viewer, or anyone without the key, makes no space (the server refuses it). The one person of a local engine may.
    ...(local || canDo(session?.user, 'tenant.spaces.create')
      ? [{ key: 'new' as const, label: t.spaces.new, run: () => setDialog('new') }]
      : []),
    // Renaming is for whoever may manage the space, and is a commit into it: not while it is read only over a quota.
    {
      key: 'rename',
      label: t.spaces.rename,
      disabled: !can(current, 'manage') || !!current?.readOnly,
      run: () => setDialog('rename'),
    },
    ...(local
      ? [
          {
            key: 'remove' as const,
            label: hasFolders(session) ? t.spaces.removeFromApp : t.spaces.deleteSpace,
            disabled: !current,
            run: () => setDialog('remove'),
          },
        ]
      : []),
    // Everyone sees the settings (the members, at least); what they may change there depends on the permissions.
    { key: 'settings', label: spaceSettingsItem(), disabled: !current, run: () => id && openSettings('general', id) },
    ...(keep.action ? [keep.action] : []),
    ...(reportable ? [{ key: 'report' as const, label: tmo.report.space, run: () => setDialog('report') }] : []),
  ]
  const invite: SpaceAction | undefined =
    session?.mode === 'accounts' && current && !current.personal && can(current, 'members')
      ? { key: 'invite', label: invites ? t.spaces.invite : t.spaces.addPeople, run: () => setDialog('invite') }
      : undefined
  const dialogs = (
    <>
      {keep.question}
      {local ? (
        <NewLocalSpaceDialog
          open={dialog === 'new'}
          onOpenChange={(o) => !o && close()}
          onCreated={(space) => navigate(spaceUrls(space.id).home())}
        />
      ) : (
        <NewSpaceDialog
          open={dialog === 'new'}
          onOpenChange={(o) => !o && close()}
          onCreated={(space, then) => {
            const home = spaceUrls(space.id).home()
            if (!then?.openSync) return navigate(home)
            // Made on this server: the address is given in the new space's sync settings.
            navigate(settingsPath('sync', space.id), { state: { from: home } satisfies SettingsState })
          }}
        />
      )}
      {dialog === 'invite' && current && <SpaceInviteDialog space={current.id} onClose={close} />}
      {dialog === 'report' && current && (
        <ReportDialog target={{ kind: 'space', space: current.id }} subject={current.name} onClose={close} />
      )}
      <RemoveSpaceDialog
        space={dialog === 'remove' && current ? current : null}
        onOpenChange={(o) => !o && close()}
        onRemoved={(gone: SpaceInfo) => {
          // The space in use is gone: `/` goes to the one left, or to the page that asks for a first one. A person who
          // has gone to another space meanwhile stays there.
          // The address is read at the time of the answer: what offered the actions may be gone by then ("Me").
          // Settings opened over a page are of the space their own address names.
          const { path } = parseAddress(window.location.pathname)
          const at = matchPath({ path: '/s/:space', end: false }, path)?.params.space
          const of = path.startsWith('/settings/') ? new URLSearchParams(window.location.search).get('space') : null
          if (gone.id === (at ?? of ?? shown.current)) navigate('/', { replace: true })
        }}
      />
      <NameDialog
        open={dialog === 'rename'}
        onOpenChange={(o) => !o && close()}
        title={t.spaces.renameTitle}
        initial={current?.name ?? ''}
        submitLabel={t.spaces.save}
        onSubmit={async (name) => {
          if (current && name !== current.name) await rename.mutateAsync({ id: current.id, name })
        }}
      />
    </>
  )
  return { actions, invite, dialogs }
}
