import { Button } from '@/components/ui/button'
import { Swap } from '@/components/ui/motion'
import { cancelRestart, restart, restartAnyway, useUpdate } from '@/lib/appUpdate'
import { tup } from '@/i18n/update'
import type { ReactNode } from 'react'
import { joinList } from '@/lib/list'

// "Restart to update", and what stands in its place while the restart waits for what is under way. `aside` is beside the
// button while nothing is.
export function RestartControls({ aside }: { aside?: ReactNode }) {
  const phase = useUpdate().restart
  const stands = phase.at === 'waiting' || phase.at === 'front' || phase.at === 'unsent'
  return (
    <Swap on={stands ? phase.at : 'button'} className="block">
      {stands ? (
        <div data-slot={`update-${phase.at}`} className="flex flex-col items-start gap-2">
          <p role="status" className="text-xs/4 text-muted-foreground">
            {phase.at === 'waiting'
              ? tup.waiting(joinList(phase.work.map((w) => tup.work[w])))
              : phase.at === 'front'
                ? tup.front
                : tup.unsent}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {phase.at === 'unsent' && (
              <Button size="sm" data-slot="update-anyway" onClick={restartAnyway}>
                {tup.anyway}
              </Button>
            )}
            <Button variant="outline" size="sm" data-slot="update-back" onClick={cancelRestart}>
              {phase.at === 'unsent' ? tup.back : tup.cancel}
            </Button>
          </div>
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
