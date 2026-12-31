import { Link, useLocation } from 'react-router'
import { Lock } from 'lucide-react'
import { useByLinkOnly, useSpaceId, useSpacePermissions } from '@/api/hooks'
import { settingsPath } from '@/components/settings/sections'
import type { SettingsState } from '@/components/settings/useSettings'
import { settingsPreload } from '@/lib/preload'
import { formatUsed } from '@/lib/usage'
import { tu } from '@/i18n/usage'
import { Disclosure } from '@/components/ui/disclosure'
import { Reveal } from '@/components/ui/motion'

// A line above the pages of a space that is read only because a byte or page quota it counts toward is over (docs/api.md,
// "Read-only over a quota"): which quota, whose, and the ways out. Everyone in the space sees it, since everyone who
// writes there is refused. The pages open read only below it, and what would be refused is not offered. The ways out
// are folded away (one line stays on a phone) and the summary is a finger-sized target.
export function ReadOnlyBar() {
  const { quota, manage } = useSpacePermissions()
  return (
    <Reveal edge open={!!quota}>
      {quota && <Bar quota={quota} manage={manage} />}
    </Reveal>
  )
}

function Bar({
  quota,
  manage,
}: {
  quota: NonNullable<ReturnType<typeof useSpacePermissions>['quota']>
  manage: boolean
}) {
  const location = useLocation()
  const space = useSpaceId()
  // Who has the space by its link is told no numbers (the answer has none for them), and has no way out to take.
  const linked = useByLinkOnly()
  const r = tu.readOnly
  const used = formatUsed(quota.quota, quota.used)
  const limit = formatUsed(quota.quota, quota.limit)
  return (
    <div
      role="status"
      data-slot="readonly-bar"
      data-quota={quota.quota}
      data-scope={quota.scope}
      data-ground="red"
      className="flex min-w-0 items-start gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive dark:text-red-300"
    >
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium break-words">{r.title(quota.quota, quota.scope)}</p>
        {/* On a phone the numbers go with the ways out, so the bar is a title and one line. */}
        {!linked && <p className="break-words max-md:hidden">{r.body(used, limit)}</p>}
        {!linked && (
          <Disclosure
            className="mt-1"
            label={r.ways}
            mark={false}
            buttonClassName="py-1 font-medium underline underline-offset-2"
          >
            <p className="mt-1 break-words md:hidden">{r.body(used, limit)}</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 break-words">
              <li>{r.free(quota.quota)}</li>
              {manage && (
                <li>
                  {r.own}{' '}
                  <Link
                    to={settingsPath('sync', space)}
                    state={{ from: location.pathname + location.search + location.hash } satisfies SettingsState}
                    {...settingsPreload}
                    className="inline-flex items-center font-medium underline underline-offset-2 touch-hit-y"
                  >
                    {r.ownLink}
                  </Link>
                </li>
              )}
              <li>{r.ask}</li>
            </ul>
          </Disclosure>
        )}
      </div>
    </div>
  )
}
