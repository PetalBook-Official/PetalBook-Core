import { Button } from '@/components/ui/button'
import { Swap } from '@/components/ui/motion'
import { cancelRestart, restart, useUpdate } from '@/lib/appUpdate'
import { tup } from '@/i18n/update'
import type { ReactNode } from 'react'
import { joinList } from '@/lib/list'

// "Restart to update", and what stands in its place while the restart waits for what is under way. `aside` is beside the
// button while nothing is.
export function RestartControls({ aside }: { aside?: ReactNode }) {
  const phase = useUpdate().restart
  return (
    <Swap on={phase.at === 'waiting' ? 'waiting' : 'button'} className="block">
      {phase.at === 'waiting' ? (
        <div data-slot="update-waiting" className="flex flex-col items-start gap-2">
          <p role="status" className="text-xs/4 text-muted-foreground">
            {tup.waiting(joinList(phase.work.map((w) => tup.work[w])))}
          </p>
          <Button variant="outline" size="sm" onClick={cancelRestart}>
            {tup.cancel}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="sm"
            data-slot="update-restart"
            busy={phase.at === 'restarting' && tup.restarting}
            onClick={() => void restart()}
          >
            {tup.restart}
          </Button>
          {aside}
        </div>
      )}
    </Swap>
  )
}
