import { useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { useAdminStatus } from '@/api/admin'
import type { ServerStatus } from '@/api/types'
import { LicensesDialog } from '@/components/licenses/OpenSourceLicenses'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { zonedTime } from '@/lib/time'
import { tc } from '@/i18n/console'
import { tl } from '@/i18n/licenses'

const tv = tc.version

// Which build this server is: a small button at the foot of the administration's sidebar, and a popover with the version,
// the commit and when it was built (or committed: a build that injected no time of its own has only the commit's), in
// the viewer's own time. Only the administrators of the whole server may read it (it comes from the status).
export function VersionBadge({ site, collapsed }: { site: boolean; collapsed: boolean }) {
  const s = useAdminStatus(site, 10 * 60_000).data
  return <Reveal open={site && !!s}>{s && <Badge s={s} collapsed={collapsed} />}</Reveal>
}

function Badge({ s, collapsed }: { s: ServerStatus; collapsed: boolean }) {
  const version = /^\d/.test(s.version) ? `v${s.version}` : s.version
  const { build } = s
  const rows: [string, string][] = [
    [tv.version, s.version],
    [tv.commit, build.commit ? (build.modified ? `${build.commit} (${tv.modified})` : build.commit) : tv.unknown],
    [build.timeKind === 'build' ? tv.buildTime : tv.commitTime, build.time ? zonedTime(build.time) : tv.unknown],
  ]
  const [popover, setPopover] = useState(false)
  const [licenses, setLicenses] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <Popover open={popover} onOpenChange={setPopover}>
      <PopoverTrigger
        ref={trigger}
        data-slot="version-badge"
        aria-label={tv.label(s.version)}
        title={tv.label(s.version)}
        className={`flex items-center rounded-md text-xs text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-sidebar-accent/60 touch-hit ${collapsed ? 'mx-auto size-8 justify-center' : 'h-7 w-full px-3'}`}
      >
        {collapsed ? (
          <Info data-slot="version-info" className="size-4 shrink-0" aria-hidden="true" strokeWidth={1.75} />
        ) : (
          <>
            <span className="truncate tabular-nums">{version}</span>
            <Info data-slot="version-info" className="ml-1.5 size-3.5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
          </>
        )}
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-[min(20rem,calc(100vw-2rem))]">
        <p className="font-medium">{tv.title}</p>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <Button
          variant="link"
          size="sm"
          className="h-auto min-h-7 self-start px-0 text-xs touch-hit"
          data-slot="licenses-open"
          onClick={() => {
            setPopover(false)
            setLicenses(true)
          }}
        >
          {tl.title}
        </Button>
      </PopoverContent>
      <LicensesDialog open={licenses} onOpenChange={setLicenses} finalFocus={trigger} />
    </Popover>
  )
}
