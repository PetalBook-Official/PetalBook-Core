import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { later, useUpdate, useUpdateWaits } from '@/lib/appUpdate'
import { tup } from '@/i18n/update'
import { RestartControls } from './RestartControls'

// A version is ready: a small card at the foot of the sidebar, and on a narrow window's "Me". Never a dialog.
export function UpdateCard({ className = '' }: { className?: string }) {
  const show = useUpdateWaits()
  const next = useUpdate().state?.next
  return (
    <Reveal open={show} className="shrink-0">
      <section data-slot="update-card" aria-label={tup.ready} className={className}>
        <div className="flex flex-col gap-3 rounded-xl border bg-background p-4">
          <div role="status">
            <p className="text-sm/5 font-medium">{tup.ready}</p>
            {next && <p className="text-xs/4 text-muted-foreground tabular-nums">{tup.version(next)}</p>}
          </div>
          <RestartControls
            aside={
              <Button variant="ghost" size="sm" title={tup.laterTitle} data-slot="update-later" onClick={later}>
                {tup.later}
              </Button>
            }
          />
        </div>
      </section>
    </Reveal>
  )
}
