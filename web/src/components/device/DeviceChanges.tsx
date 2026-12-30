import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { CopyCheck, FilePen, FilePlus2, FolderInput, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react'
import { knownPages } from '@/components/editor/PageHead'
import { buttonVariants } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ListEnd, useLongList } from '@/components/ui/long-list'
import { Arrive, Rows, Swap } from '@/components/ui/motion'
import { scrollFadeDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { useCopies } from '@/hooks/use-copies'
import { unsentOf } from '@/editor/unsentOf'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { currentPersonId } from '@/lib/currentPerson'
import { readCopies, type DeviceItem } from '@/lib/deviceCopies'
import { InnerStep } from '@/components/ui/question'
import { ROW_ICON, ROW_ONE } from '@/lib/listRow'
import { touchHit } from '@/lib/touch'
import { spaceUrls } from '@/lib/urls'
import { cn } from '@/lib/utils'
import type { Change } from './changeVersions'
import { useLook, WithChange, withChangeWide } from './WithChange'
import { keptTwice, kindOf, shownName, whyHeld, type ShownName } from './reasons'

// So many rows are drawn at a time.
const STEP = 100
const ICONS: Partial<Record<DeviceItem['kind'], LucideIcon>> = { new: FilePlus2, moved: FolderInput, deleted: Trash2 }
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
  const back = useRef<(() => void) | null>(null)
  const leave = () => onOpenChange(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next || details.reason !== 'escape-key' || !back.current) return onOpenChange(next)
        details.cancel()
        back.current()
      }}
    >
      <DialogContent scroll data-slot="device-changes" className={cn('sm:max-w-md', withChangeWide)}>
        <InnerStep value={back}>
          <WithChange className="min-h-0 flex-1" onLeave={leave}>
            {/* (Drawn, and its pages looked up, only while the dialog is there.) */}
            <Changes space={space} onLeave={leave} />
          </WithChange>
        </InnerStep>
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
  const more = useLongList(items, (x) => x.path ?? '', { first: STEP, from: Infinity })
  const drawn = more.shown.length
  const listed = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useScrollFadeDown(body)
  const conflicts = useMemo(() => keptTwice(got?.conflicts), [got])
  // What the lists have read of these pages.
  const qc = useQueryClient()
  const known = useMemo(() => {
    const ids = [...items.slice(0, drawn).map((x) => x.page), ...conflicts.flatMap((c) => [c.page, c.copyPage])]
    return knownPages(
      qc,
      space,
      ids.filter((id) => id !== undefined),
    )
  }, [qc, space, items, drawn, conflicts])
  const nameOf = (page?: string, path?: string) => shownName(page, path, page ? known.get(page) : undefined)
  // Texts of this window that the device did not take (`window`).
  const texts = stays.get(space) === 'window' ? unsentOf(currentPersonId()) : []
  const mine = texts
    .filter((x) => x.kind === 'page' && x.space === space)
    .map((x) => ({ name: x.name, page: decodeURIComponent(x.ref.split('/')[2]), text: x }))
    .filter((x) => !items.some((y) => y.page === x.page))
  const n = items.length + mine.length
  const urls = spaceUrls(space)
  // One line for each: what it is, by its icon and a word at the end. What is written in a page is quiet here. Only what
  // does not go by itself has a second line.
  const look = useLook()!
  const row = (
    key: string,
    change: Omit<Change, 'name' | 'space'>,
    name: ShownName,
    Icon: LucideIcon,
    what: string,
    why = '',
  ) => {
    const content = (
      <>
        <span className={cn(ROW_ICON, why && 'text-warning-text')}>
          <Icon aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <p className={cn('truncate text-sm/5', name.untitled && 'text-muted-foreground')}>{name.text}</p>
          {why && <p className="text-xs/4 break-words text-warning-text first-letter:uppercase">{why}</p>}
        </span>
        {what && <p className="max-w-[45%] shrink-0 truncate text-xs/4 text-muted-foreground">{what}</p>}
      </>
    )
    return (
      <li key={key} className="min-w-0">
        <button
          type="button"
          onClick={(e) => look({ name: name.text, space, ...change }, e.currentTarget)}
          className={cn(
            'flex items-center gap-2 py-1.5',
            ROW_ONE,
            '-mx-2 w-[calc(100%+1rem)] rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50',
          )}
        >
          {content}
        </button>
      </li>
    )
  }
  const says = n > 0 || waits ? list.help : list.none
  return (
    <>
      {/* (Right before what scrolls, which fades under it.) */}
      <DialogHeader className="pr-9">
        <DialogTitle>{list.title}</DialogTitle>
        <DialogDescription>
          <Swap on={says}>{says}</Swap>
        </DialogDescription>
      </DialogHeader>
      <DialogBody ref={body} className={cn('shrink! grid-cols-[minmax(0,1fr)]', scrollFadeDownClass)}>
        <Arrive waiting={waits && <p className="text-muted-foreground">{list.loading}</p>}>
          {n > 0 && (
            <div
              ref={listed}
              role="group"
              tabIndex={-1}
              aria-label={list.title}
              data-slot="device-changes-list"
              className="outline-none"
            >
              <Rows as="ul">
                {mine.map((x) =>
                  row(
                    x.page,
                    { text: x.text },
                    { text: x.name || t.editor.untitled, untitled: !x.name },
                    TriangleAlert,
                    '',
                    t.unsent.attention,
                  ),
                )}
                {more.shown.map((x) =>
                  row(
                    x.page ?? `/${x.path ?? ''}`,
                    { item: { page: x.page, path: x.path, kind: x.kind } },
                    nameOf(x.page, x.path),
                    whyHeld(x) ? TriangleAlert : (ICONS[x.kind] ?? FilePen),
                    x.kind === 'unreadable' ? '' : kindOf(x),
                    whyHeld(x),
                  ),
                )}
              </Rows>
              <ListEnd
                none={false}
                next={more.next}
                onMore={() => {
                  // The button goes with the last step.
                  if (items.length - drawn <= STEP) listed.current?.focus({ preventScroll: true })
                  more.showMore()
                }}
              />
            </div>
          )}
          {conflicts.length > 0 && (
            <section className="mt-3 grid gap-1 pb-fade">
              <h3 className="text-sm font-medium">{list.conflicts}</h3>
              <p className="text-xs text-muted-foreground">{list.conflictsHelp}</p>
              <Rows as="ul">
                {conflicts.map((c) => (
                  <Twice key={c.copyPage ?? c.copyPath} name={nameOf(c.page, c.path)}>
                    {[
                      { page: c.page, path: c.path, words: list.original },
                      { page: c.copyPage, path: c.copyPath, words: list.copy },
                    ].map(({ page, path, words }) =>
                      page ? (
                        <Link
                          key={words}
                          to={urls.page(page)}
                          onClick={onLeave}
                          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), touchHit)}
                        >
                          {words}
                        </Link>
                      ) : (
                        // A file that is no page cannot be opened.
                        <span key={words} className="self-center text-xs break-words text-muted-foreground">
                          {words}: {nameOf(page, path).text}
                        </span>
                      ),
                    )}
                  </Twice>
                ))}
              </Rows>
            </section>
          )}
        </Arrive>
      </DialogBody>
    </>
  )
}

// A page of which there are two: its name once, and a way to each.
const Twice = ({ name, children }: { name: ShownName; children: ReactNode }) => (
  <li className="grid min-w-0 gap-1.5 py-1.5">
    <span className="flex min-w-0 items-center gap-2">
      <span className={ROW_ICON}>
        <CopyCheck aria-hidden />
      </span>
      <span className={cn('truncate text-sm/5', name.untitled && 'text-muted-foreground')}>{name.text}</span>
    </span>
    <span className="flex flex-wrap gap-(--press-gap) pl-8">{children}</span>
  </li>
)
