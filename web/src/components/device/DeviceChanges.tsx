import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCopies } from '@/hooks/use-copies'
import { unsentOf } from '@/editor/unsentOf'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { currentPersonId } from '@/lib/currentPerson'
import type { DeviceItem } from '@/lib/deviceCopies'
import { spaceUrls } from '@/lib/urls'
import { nameAt, whyHeld } from './reasons'

const STEP = 100

function kindOf({ kind, from }: DeviceItem): string {
  const { kinds } = tk.list
  if (kind === 'moved') return from ? kinds.moved(from.replace(/\.md$/i, '')) : kinds.movedOnly
  return kind === 'new' || kind === 'deleted' || kind === 'draft' || kind === 'unreadable' ? kinds[kind] : kinds.changed
}

// Everything of a space that is on this device and not on the server, those that do not go by themselves first, and the
// pages of which both versions were kept.
export function DeviceChanges({
  space,
  open,
  onOpenChange,
}: {
  space: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { copies, changes, stays } = useCopies()
  const { list } = tk
  const got = changes.get(space)
  const waits = !got && (copies.find((c) => c.space === space)?.unsent ?? 0) > 0
  const items = [...(got?.items ?? [])].sort((a, b) => Number(!!whyHeld(b)) - Number(!!whyHeld(a)))
  const conflicts = got?.conflicts ?? []
  // Texts of this window that the device did not take (`window`).
  const texts = open && stays.get(space) === 'window' ? unsentOf(currentPersonId()) : []
  const mine = texts
    .filter((x) => x.kind === 'page' && x.space === space)
    .map((x) => ({ name: x.name || list.unnamed, page: decodeURIComponent(x.ref.split('/')[2]) }))
    .filter((x) => !items.some((y) => y.page === x.page))
  const urls = spaceUrls(space)
  const close = () => onOpenChange(false)
  const row = (key: string, page: string | undefined, content: ReactNode) => (
    <li key={key} className="min-w-0">
      {page ? (
        <Link
          to={urls.page(page)}
          onClick={close}
          className="-mx-2 block rounded-lg px-2 py-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {content}
        </Link>
      ) : (
        <div className="py-2">{content}</div>
      )}
    </li>
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent scroll data-slot="device-changes" className="sm:max-w-md">
        <DialogHeader className="pr-9">
          <DialogTitle>{list.title}</DialogTitle>
          <DialogDescription>
            {items.length + mine.length > 0 ? list.help : waits ? list.loading : list.none}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-3">
          {items.length + mine.length > 0 && (
            <ul>
              {mine.map((x) =>
                row(
                  x.page,
                  x.page,
                  <>
                    <p className="truncate font-medium">{x.name}</p>
                    <p className="text-xs text-warning-text">{t.unsent.attention}</p>
                  </>,
                ),
              )}
              {items.slice(0, STEP).map((x) =>
                row(
                  x.page ?? x.path ?? '',
                  x.kind === 'deleted' ? undefined : x.page,
                  <>
                    <p className="truncate font-medium">{nameAt(x.path)}</p>
                    <p className="text-xs break-words text-muted-foreground">{kindOf(x)}</p>
                    {whyHeld(x) && (
                      <p className="text-xs break-words text-warning-text first-letter:uppercase">{whyHeld(x)}</p>
                    )}
                  </>,
                ),
              )}
              {items.length > STEP && (
                <li className="py-2 text-muted-foreground">{tk.list.more(items.length - STEP)}</li>
              )}
            </ul>
          )}
          {conflicts.length > 0 && (
            <section className="grid gap-1">
              <h3 className="font-medium">{list.conflicts}</h3>
              <p className="text-xs text-muted-foreground">{list.conflictsHelp}</p>
              <ul>
                {conflicts.flatMap((c, i) => [
                  row(`${i} original`, c.page, <Version name={nameAt(c.path)} which={list.original} />),
                  row(`${i} copy`, c.copyPage, <Version name={nameAt(c.copyPath)} which={list.copy} />),
                ])}
              </ul>
            </section>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

const Version = ({ name, which }: { name: string; which: string }) => (
  <>
    <p className="truncate font-medium">{name}</p>
    <p className="text-xs text-muted-foreground">{which}</p>
  </>
)
