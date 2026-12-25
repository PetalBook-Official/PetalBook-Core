import { useEffect, useMemo, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { knownPages } from '@/components/editor/PageHead'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Arrive, Rows, Swap } from '@/components/ui/motion'
import { useCopies } from '@/hooks/use-copies'
import { unsentOf } from '@/editor/unsentOf'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { currentPersonId } from '@/lib/currentPerson'
import { readCopies, type DeviceItem } from '@/lib/deviceCopies'
import { ROW_TITLE, ROW_UNTITLED } from '@/lib/listRow'
import { spaceUrls } from '@/lib/urls'
import { keptTwice, kindOf, shownName, whyHeld, type ShownName } from './reasons'

const STEP = 100
const NONE: never[] = []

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
  const { list } = tk
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent scroll data-slot="device-changes" className="sm:max-w-md">
        <DialogHeader className="pr-9">
          <DialogTitle>{list.title}</DialogTitle>
        </DialogHeader>
        {/* (Drawn, and its pages looked up, only while the dialog is there.) */}
        <Changes space={space} onLeave={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function Changes({ space, onLeave }: { space: string; onLeave: () => void }) {
  const { copies, changes, stays } = useCopies()
  // Another page may have taken the place of one, at the same numbers.
  useEffect(() => void readCopies(), [])
  const { list } = tk
  const got = changes.get(space)
  const waits = !got && (copies.find((c) => c.space === space)?.unsent ?? 0) > 0
  const all = got?.items ?? (NONE as DeviceItem[])
  const items = useMemo(() => [...all].sort((a, b) => Number(!!whyHeld(b)) - Number(!!whyHeld(a))), [all])
  const conflicts = useMemo(() => keptTwice(got?.conflicts), [got])
  // What the lists have read of these pages.
  const qc = useQueryClient()
  const known = useMemo(() => {
    const ids = [...items.slice(0, STEP).map((x) => x.page), ...conflicts.flatMap((c) => [c.page, c.copyPage])]
    return knownPages(
      qc,
      space,
      ids.filter((id) => id !== undefined),
    )
  }, [qc, space, items, conflicts])
  const nameOf = (page?: string, path?: string) => shownName(page, path, page ? known.get(page) : undefined)
  // Texts of this window that the device did not take (`window`).
  const texts = stays.get(space) === 'window' ? unsentOf(currentPersonId()) : []
  const mine = texts
    .filter((x) => x.kind === 'page' && x.space === space)
    .map((x) => ({ name: x.name, page: decodeURIComponent(x.ref.split('/')[2]) }))
    .filter((x) => !items.some((y) => y.page === x.page))
  const n = items.length + mine.length
  const urls = spaceUrls(space)
  const row = (key: string, page: string | undefined, name: ShownName, more: ReactNode) => {
    const content = (
      <>
        <p className={name.untitled ? ROW_UNTITLED : ROW_TITLE}>{name.text}</p>
        {more}
      </>
    )
    return (
      <li key={key} className="min-w-0">
        {page ? (
          <Link
            to={urls.page(page)}
            onClick={onLeave}
            className="-mx-2 block rounded-lg px-2 py-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {content}
          </Link>
        ) : (
          <div className="py-2">{content}</div>
        )}
      </li>
    )
  }
  const says = n > 0 || waits ? list.help : list.none
  return (
    <>
      <DialogDescription className="-mt-2">
        <Swap on={says}>{says}</Swap>
      </DialogDescription>
      <DialogBody className="grid-cols-[minmax(0,1fr)]">
        <Arrive waiting={waits && <p className="text-muted-foreground">{list.loading}</p>}>
          {n > 0 && (
            <Rows as="ul">
              {mine.map((x) =>
                row(
                  x.page,
                  x.page,
                  { text: x.name || t.editor.untitled, untitled: !x.name },
                  <p className="text-xs text-warning-text">{t.unsent.attention}</p>,
                ),
              )}
              {items.slice(0, STEP).map((x) =>
                row(
                  x.page ?? `/${x.path ?? ''}`,
                  x.kind === 'deleted' ? undefined : x.page,
                  nameOf(x.page, x.path),
                  <>
                    <p className="text-xs break-words text-muted-foreground">{kindOf(x)}</p>
                    {whyHeld(x) && (
                      <p className="text-xs break-words text-warning-text first-letter:uppercase">{whyHeld(x)}</p>
                    )}
                  </>,
                ),
              )}
              {items.length > STEP && (
                <li key="more" className="py-2 text-muted-foreground">
                  {list.more(items.length - STEP)}
                </li>
              )}
            </Rows>
          )}
          {conflicts.length > 0 && (
            <section className="grid gap-1 pb-fade">
              <h3 className="font-medium">{list.conflicts}</h3>
              <p className="text-xs text-muted-foreground">{list.conflictsHelp}</p>
              <Rows as="ul">
                {conflicts.flatMap((c) => {
                  const key = c.copyPage ?? c.copyPath ?? ''
                  return [
                    row(`${key} original`, c.page, nameOf(c.page, c.path), <Which>{list.original}</Which>),
                    row(`${key} copy`, c.copyPage, nameOf(c.copyPage, c.copyPath), <Which>{list.copy}</Which>),
                  ]
                })}
              </Rows>
            </section>
          )}
        </Arrive>
      </DialogBody>
    </>
  )
}

const Which = ({ children }: { children: string }) => <p className="text-xs text-muted-foreground">{children}</p>
