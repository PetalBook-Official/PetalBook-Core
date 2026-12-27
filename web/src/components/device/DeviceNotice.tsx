import { useState } from 'react'
import { CopyCheck, TriangleAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { useOpenSettings } from '@/components/settings/useSettings'
import type { SpaceInfo } from '@/api/types'
import { Reveal, Swap } from '@/components/ui/motion'
import { useCopies } from '@/hooks/use-copies'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { currentPersonId } from '@/lib/currentPerson'
import { ASIDE_DAYS, toldOfAside } from '@/lib/deviceCopies'
import { exportCopy, exportsCopies } from '@/lib/shell'
import { DeviceChanges } from './DeviceChanges'
import { copyTrouble, keptTwice, reasonOf } from './reasons'

// A line above the pages of a space an app keeps on this device: something in it was not sent and will not go by itself,
// and why; the copy itself could not be made or is not up to date; texts are kept beside it, for a time once the person
// knows; or both versions of a page were kept. The last two can be put away, until there is another.
const seenKey = (space: string) => `pb.device-conflicts.${currentPersonId() ?? ''}/${space}`
function readSeen(space: string): string {
  try {
    return localStorage.getItem(seenKey(space)) ?? ''
  } catch {
    return ''
  }
}

const WAY =
  'relative rounded-sm font-medium underline underline-offset-2 outline-none pb-fade touch-hit focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50'

type Kind = 'held' | 'copy' | 'aside' | 'conflicts'

export function DeviceNotice({ space }: { space: SpaceInfo }) {
  const { copies, changes, stays } = useCopies()
  const [seen, setSeen] = useState(() => readSeen(space.id))
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const copy = copies.find((c) => c.space === space.id)
  const list = changes.get(space.id)
  const reason = copy ? reasonOf(copy, list?.items ?? [], stays.get(space.id)) : ''
  const trouble = copy ? copyTrouble(copy, space.name) : ''
  // Being told starts the time until they are deleted, so only where they can be saved.
  const aside = (exportsCopies() && copy?.aside) || 0
  const conflicts = keptTwice(list?.conflicts)
  const these = conflicts.map((c) => c.copyPage ?? c.copyPath ?? '').join(' ')
  const now: { kind: Kind; text: string } = reason
    ? { kind: 'held', text: tk.notice.notSent(space.name, reason) }
    : trouble
      ? { kind: 'copy', text: trouble }
      : aside > 0
        ? { kind: 'aside', text: tk.notice.aside(aside, space.name, ASIDE_DAYS) }
        : {
            kind: 'conflicts',
            text: conflicts.length > 0 && these !== seen ? tk.notice.conflicts(conflicts.length) : '',
          }
  const { text } = now
  // It keeps its words while it goes.
  const [last, setLast] = useState(now)
  if (text && (text !== last.text || now.kind !== last.kind)) setLast(now)
  const during = async (work: Promise<unknown>) => {
    setBusy(true)
    // (Not answered: it stays, and can be pressed again.)
    await work.catch(() => undefined)
    setBusy(false)
  }
  const save = async () => {
    const done = await exportCopy(space.id)
    if (done === 'failed') toast.error(tk.notice.saveFailed)
    // An export alone does not count as told: the app may not have got it to a place of the person's.
    if (done === 'done') await toldOfAside(space.id, aside)
  }
  const dismiss = () => {
    if (last.kind === 'aside') return void during(toldOfAside(space.id, aside))
    try {
      localStorage.setItem(seenKey(space.id), these)
    } catch {
      // Put away until the space is left.
    }
    setSeen(these)
  }
  const openSettings = useOpenSettings()
  const full = copy?.reason === 'disk_full' && (last.kind === 'held' || last.kind === 'copy')
  const Icon = last.kind === 'conflicts' ? CopyCheck : TriangleAlert
  const more = last.kind === 'aside' ? tk.signOut.export : last.kind === 'copy' ? '' : tk.notice.view
  return (
    <>
      <Reveal edge open={text !== ''}>
        {last.text && (
          <div
            role="status"
            data-slot="device-notice"
            data-kind={last.kind}
            data-ground="amber"
            className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 max-[359px]:px-3 text-sm text-amber-900 dark:text-amber-200"
          >
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 break-words">
              <Swap on={last.text}>
                {last.text}{' '}
                {more && (
                  <button
                    type="button"
                    aria-haspopup={last.kind === 'aside' ? undefined : 'dialog'}
                    disabled={busy}
                    onClick={() => (last.kind === 'aside' ? void during(save()) : setOpen(true))}
                    className={WAY}
                  >
                    {more}
                  </button>
                )}{' '}
                {full && (
                  <button type="button" onClick={() => openSettings('storage')} className={WAY}>
                    {t.settingsUi.sections.storage}
                  </button>
                )}
              </Swap>
            </p>
            {(last.kind === 'aside' || last.kind === 'conflicts') && (
              <button
                type="button"
                disabled={busy}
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
