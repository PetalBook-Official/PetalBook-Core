import { useState } from 'react'
import { CopyCheck, TriangleAlert, X } from 'lucide-react'
import type { SpaceInfo } from '@/api/types'
import { Reveal, Swap } from '@/components/ui/motion'
import { useCopies } from '@/hooks/use-copies'
import { tk } from '@/i18n/kept'
import { currentPersonId } from '@/lib/currentPerson'
import { DeviceChanges } from './DeviceChanges'
import { keptTwice, reasonOf } from './reasons'

// A line above the pages of a space an app keeps on this device: something in it was not sent and will not go by itself,
// and why; or both versions of a page were kept. The second can be put away, until there is another.
const seenKey = (space: string) => `pb.device-conflicts.${currentPersonId() ?? ''}/${space}`
function readSeen(space: string): string {
  try {
    return localStorage.getItem(seenKey(space)) ?? ''
  } catch {
    return ''
  }
}

export function DeviceNotice({ space }: { space: SpaceInfo }) {
  const { copies, changes, stays } = useCopies()
  const [seen, setSeen] = useState(() => readSeen(space.id))
  const [open, setOpen] = useState(false)
  const copy = copies.find((c) => c.space === space.id)
  const list = changes.get(space.id)
  const reason = copy ? reasonOf(copy, list?.items ?? [], stays.get(space.id)) : ''
  const conflicts = keptTwice(list?.conflicts)
  const these = conflicts.map((c) => c.copyPage ?? c.copyPath ?? '').join(' ')
  const text = reason
    ? tk.notice.notSent(space.name, reason)
    : conflicts.length > 0 && these !== seen
      ? tk.notice.conflicts(conflicts.length)
      : ''
  // It keeps its words while it goes.
  const [last, setLast] = useState({ text, reason })
  if (text && text !== last.text) setLast({ text, reason })
  const dismiss = () => {
    try {
      localStorage.setItem(seenKey(space.id), these)
    } catch {
      // Put away until the space is left.
    }
    setSeen(these)
  }
  const Icon = last.reason ? TriangleAlert : CopyCheck
  return (
    <>
      <Reveal edge open={text !== ''}>
        {last.text && (
          <div
            role="status"
            data-slot="device-notice"
            data-kind={last.reason ? 'held' : 'conflicts'}
            className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 max-[359px]:px-3 text-sm text-amber-900 dark:text-amber-200"
          >
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 break-words">
              <Swap on={last.text}>
                {last.text}{' '}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setOpen(true)}
                  className="relative rounded-sm font-medium underline underline-offset-2 outline-none touch-hit focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {tk.notice.view}
                </button>
              </Swap>
            </p>
            {!last.reason && (
              <button
                type="button"
                onClick={dismiss}
                aria-label={tk.notice.dismiss}
                title={tk.notice.dismiss}
                className="relative -m-1 rounded p-1 outline-none pb-fade touch-hit hover:bg-amber-500/20 focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        )}
      </Reveal>
      <DeviceChanges space={space.id} open={open} onOpenChange={setOpen} />
    </>
  )
}
