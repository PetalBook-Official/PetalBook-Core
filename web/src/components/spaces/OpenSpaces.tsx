// The spaces open to the organization (GET /api/spaces/open): found by name, opened, and added to one's own list.

import { useState } from 'react'
import { Link } from 'react-router'
import { Book, BookmarkMinus, BookmarkPlus, Check } from 'lucide-react'
import { toast } from 'sonner'
import { useAddSpace, useOpenSpaces, useSpaces } from '@/api/hooks'
import type { OpenSpace } from '@/api/types'
import { ErrorState } from '@/components/common'
import { ListSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Reveal, Rows } from '@/components/ui/motion'
import { failureText } from '@/lib/failure'
import { ROW, ROW_ICON, ROW_LINK, ROW_LIST, ROW_LIST_OUT, ROW_MARK, ROW_MENU, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import { touchField } from '@/lib/touch'
import { useDebounced } from '@/lib/useDebounced'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { SpaceMark } from './SpaceMark'

export function OpenSpaces({ org }: { org: string }) {
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 250)
  const open = useOpenSpaces(q)
  const mine = useSpaces().data?.spaces ?? []
  const rows = open.data?.pages.flatMap((p) => p.spaces) ?? []
  // Once the field is there it stays, whatever a search comes to: the person may be typing in it.
  const [started, setStarted] = useState(false)
  if (!started && !open.isPending) setStarted(true)
  if (!started && open.isPending) return <ListSkeleton toolbar="field" />
  const moreFailed = open.isFetchNextPageError
  let found
  if (open.isPending) found = <ListSkeleton />
  else if (open.isError && !open.data)
    found = (
      <div className="pb-fade">
        <ErrorState error={open.error} message={tsh.openLoadFailed} onRetry={() => void open.refetch()} />
      </div>
    )
  else
    found = (
      <>
        <Rows aria-label={tsh.openTab} className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
          {rows.map((s) => (
            <Found key={s.id} space={s} added={!!mine.find((x) => x.id === s.id)?.added} />
          ))}
          {rows.length === 0 && (
            <li key="none" className="px-2 py-4 text-sm text-muted-foreground">
              {q ? tsh.noMatch : tsh.noneOpen(org)}
            </li>
          )}
        </Rows>
        <Reveal open={moreFailed}>
          <p role="alert" className="text-center text-sm text-muted-foreground">
            {tsh.moreLoadFailed}
          </p>
        </Reveal>
        {open.hasNextPage && (
          <div className="flex justify-center">
            <Button variant="outline" busy={open.isFetchingNextPage} onClick={() => void open.fetchNextPage()}>
              {moreFailed ? tsh.retry : tsh.showMore}
            </Button>
          </div>
        )}
      </>
    )
  return (
    <>
      <input
        type="search"
        data-ghost-text=""
        value={search}
        maxLength={80}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={tsh.searchOpen}
        aria-label={tsh.searchOpen}
        className={`w-full rounded-md border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden ${touchField}`}
      />
      {found}
    </>
  )
}

// One open space: its icon and name, what the person can do in it, and whether it is in their list (`added`: by their
// own choice, which they can take back here).
function Found({ space, added }: { space: OpenSpace; added: boolean }) {
  const toggle = useAddSpace()
  const run = (add: boolean) =>
    toggle.mutate(
      { id: space.id, add },
      {
        onSuccess: () => void toast.success(add ? tsh.added(space.name) : tsh.removed(space.name)),
        onError: (e) => void toast.error(t.fmt.labeled(add ? tsh.addFailed : tsh.removeFailed, failureText(e))),
      },
    )
  // While a change is on its way the button keeps what it was pressed as, until both lists have answered.
  const add = toggle.isPending ? toggle.variables.add : !space.listed
  const Mark = add ? BookmarkPlus : BookmarkMinus
  const label = add ? tsh.addNamed(space.name) : tsh.removeNamed(space.name)
  return (
    <li className={`${ROW} ${ROW_TWO}`} data-slot="open-space-row">
      <Link to={spaceUrls(space.id).home()} title={space.name} className={ROW_LINK}>
        <span className={ROW_ICON}>
          <SpaceMark icon={space.icon} className={ROW_MARK} fallback={<Book aria-hidden="true" />} />
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className={ROW_TITLE}>{space.name}</span>
          <span className="flex min-w-0 items-center gap-1 text-xs/4 text-muted-foreground">
            <span className="truncate">{space.access === 'edit' ? tsh.canEdit : tsh.canRead}</span>
            {space.listed && (
              <span className="pb-fade flex shrink-0 items-center gap-1">
                <span aria-hidden="true">·</span>
                <Check aria-hidden="true" className="size-3" />
                {tsh.listed}
              </span>
            )}
          </span>
        </span>
      </Link>
      {add || added || toggle.isPending ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          title={label}
          busy={toggle.isPending}
          // Busy, not gone: the focus stays on it.
          focusableWhenDisabled
          onClick={() => run(add)}
          className={ROW_MENU}
        >
          <Mark key={String(add)} aria-hidden="true" className="pb-fade size-4" />
        </Button>
      ) : (
        // A member's space is theirs already: the room of the button, so the rows line up.
        <span aria-hidden="true" className="size-9 shrink-0" />
      )}
    </li>
  )
}
