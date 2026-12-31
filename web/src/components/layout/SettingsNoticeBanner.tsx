import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { TriangleAlert } from 'lucide-react'
import { useSpaceId, useSpacePermissions, useTypes } from '@/api/hooks'
import type { SettingsNotice } from '@/api/types'
import { settingsPath } from '@/components/settings/sections'
import type { SettingsState } from '@/components/settings/useSettings'
import { t } from '@/i18n'
import { inPlace } from '@/lib/place'
import { Notice } from '@/components/layout/Notice'

// The notice for those who manage a space while a settings file of the space cannot be read or
// lost entries: the details are in the settings (Types). It can be put away; a notice that says something new shows it
// again. Others never see it (the server tells only those who manage the space).

const alarming = (n: SettingsNotice): boolean => n.unreadable || (n.lost?.length ?? 0) > 0

const dismissKey = (space: string) => `pb.settingsNotice.${space}`
// What the line is about: once put away, it stays away until this changes.
const noticeSig = (list: readonly SettingsNotice[]): string =>
  JSON.stringify(
    list
      .filter(alarming)
      .map((n) => [n.file, n.entry ?? '', n.unreadable, n.since?.commit ?? n.since?.time ?? '', n.lost ?? []]),
  )

function readDismissed(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function SettingsNoticeBanner() {
  const space = useSpaceId()
  const location = useLocation()
  const { manage } = useSpacePermissions()
  const types = useTypes(manage)
  const key = dismissKey(space)
  const [dismissed, setDismissed] = useState(() => ({ key, sig: readDismissed(key) }))
  const gone = dismissed.key === key ? dismissed.sig : readDismissed(key)
  const list = manage ? (types.data?.settingsNotices ?? []).filter(alarming) : []
  const sig = noticeSig(list)
  const shown = list.length > 0 && gone !== sig
  const dismiss = () => {
    try {
      localStorage.setItem(key, sig)
    } catch {
      // Storage blocked: put away until the page is left.
    }
    setDismissed({ key, sig })
  }
  const navigate = useNavigate()
  const [last, setLast] = useState(list)
  if (shown && sig !== noticeSig(last)) setLast(list)
  return (
    <Notice
      open={shown}
      kind="settings"
      tone="warning"
      slot="settings-notice"
      icon={<TriangleAlert />}
      text={
        last.some((n) => n.unreadable)
          ? inPlace(t.settingsNotice.unreadable, t.local.settingsUnreadable)
          : t.settingsNotice.lost
      }
      actions={[
        {
          label: t.settingsNotice.details,
          onClick: () =>
            void navigate(settingsPath('types', space), {
              state: { from: location.pathname + location.search + location.hash } satisfies SettingsState,
            }),
        },
      ]}
      close={{ label: t.settingsNotice.dismiss, onClose: dismiss }}
    />
  )
}
