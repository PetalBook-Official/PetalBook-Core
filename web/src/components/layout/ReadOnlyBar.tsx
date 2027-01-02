import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Lock } from 'lucide-react'
import { useByLinkOnly, useSpaceId, useSpacePermissions } from '@/api/hooks'
import { settingsPath } from '@/components/settings/sections'
import type { SettingsState } from '@/components/settings/useSettings'
import { settingsPreload } from '@/lib/preload'
import { formatUsed } from '@/lib/usage'
import { tu } from '@/i18n/usage'
import { Notice } from '@/components/layout/Notice'

// The notice of a space that is read only because a byte or page quota it counts toward is over (docs/api.md, "Read-only
// over a quota"): one sentence, and a button for the numbers and the ways out. Everyone in the space sees it, since
// everyone who writes there is refused. The pages open read only below it, and what would be refused is not offered.
export function ReadOnlyBar() {
  const { quota, manage } = useSpacePermissions()
  const location = useLocation()
  const space = useSpaceId()
  // Who has the space by its link is told no numbers (the answer has none for them), and has no way out to take.
  const linked = useByLinkOnly()
  const navigate = useNavigate()
  const r = tu.readOnly
  const [last, setLast] = useState(quota)
  if (quota && quota !== last) setLast(quota)
  if (!last) return null
  const sync = () =>
    void navigate(settingsPath('sync', space), {
      state: { from: location.pathname + location.search + location.hash } satisfies SettingsState,
    })
  return (
    <Notice
      open={!!quota}
      placed={false}
      kind="read-only"
      tone="readonly"
      slot="readonly-bar"
      data={{ 'data-quota': last.quota, 'data-scope': last.scope }}
      icon={<Lock />}
      text={r.title(last.quota, last.scope)}
      actions={
        linked
          ? []
          : [
              {
                label: r.ways,
                dialog: true,
                popup: (
                  <>
                    <p className="break-words">
                      {r.body(formatUsed(last.quota, last.used), formatUsed(last.quota, last.limit))}
                    </p>
                    <ul className="list-disc space-y-1 pl-5 break-words">
                      <li>{r.free(last.quota)}</li>
                      {manage && (
                        <li>
                          {r.own}{' '}
                          <button
                            type="button"
                            onClick={sync}
                            {...settingsPreload}
                            className="cursor-pointer font-medium underline underline-offset-2 touch-hit-y"
                          >
                            {r.ownLink}
                          </button>
                        </li>
                      )}
                      <li>{r.ask}</li>
                    </ul>
                  </>
                ),
              },
            ]
      }
    />
  )
}
