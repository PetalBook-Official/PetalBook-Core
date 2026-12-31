import { useState } from 'react'
import { Cloud, X } from 'lucide-react'
import { useSpaceId, useSpacePermissions, useSpaces } from '@/api/hooks'
import { LOOK } from '@/components/announcements/levels'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { longDate } from '@/lib/time'
import { ts } from '@/i18n/storage'
import { requestOnboarding } from '@/lib/onboarding'

// A line above the pages of a space that the storage policy asks to have a repository of its own and that has none yet
// (docs/api.md, "Server storage"): by when, or that the space is read-only now. Everyone in the space sees it. Who
// manages it has the button, which opens the guide (what is left to do is told there); the others are sent to the owner.
// Before the day it can be put away until tomorrow; after it, it stays, because it says why saving fails. It looks as the
// rows above the app do (components/layout/TopRow); on a phone the button stands under the sentence.
const dayKey = (space: string) => `pb.storageNotice.${space}`
const today = () => new Date().toISOString().slice(0, 10)

function readDismissed(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function StorageNoticeBanner() {
  const space = useSpaceId()
  const { manage } = useSpacePermissions()
  const spaces = useSpaces()
  const key = dayKey(space)
  const [dismissed, setDismissed] = useState(() => ({ key, day: readDismissed(key) }))
  const gone = (dismissed.key === key ? dismissed.day : readDismissed(key)) === today()
  const note = spaces.data?.spaces.find((s) => s.id === space)?.storage?.remote
  const overdue = !!note?.overdue
  const shown = !!note && (overdue || !gone)
  const dismiss = () => {
    try {
      localStorage.setItem(key, today())
    } catch {
      // Storage blocked: put away until the page is left.
    }
    setDismissed({ key, day: today() })
  }
  const look = LOOK[overdue ? 'red' : 'amber']
  const n = ts.notice
  const text = (day: string) => (overdue ? (manage ? n.overdue : n.overdueAsk) : (manage ? n.grace : n.graceAsk)(day))
  return (
    <Reveal edge open={shown}>
      {shown && (
        <div
          role="status"
          data-slot="storage-notice"
          data-overdue={overdue}
          data-ground={overdue ? 'row-red' : 'row-amber'}
          className={`flex items-start gap-2 border-b px-4 py-2 text-sm sm:items-center ${overdue ? 'border-transparent' : 'border-amber-500/30'} ${look.bar}`}
        >
          <Cloud className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
            <p className="min-w-0 font-medium wrap-anywhere sm:flex-1">{text(longDate(note.deadline))}</p>
            {manage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => requestOnboarding({ kind: 'repo' })}
                className={`min-h-8 shrink-0 px-3.5 touch-hit ${look.button}`}
              >
                {n.connect}
              </Button>
            )}
          </div>
          {!overdue && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={dismiss}
              aria-label={n.dismiss}
              title={n.dismiss}
              className={`-mr-2 size-8 shrink-0 pointer-coarse:size-8 touch-hit max-sm:-mt-1.5 ${look.close}`}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </Reveal>
  )
}
