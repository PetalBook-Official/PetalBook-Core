// All the tags of a space on one page: to find one, to sort them, and to rename, merge or delete one. The sidebar shows
// only the most used; this is the rest. One request reads every tag with its count and time (GET tags), so searching
// and sorting are done here, and the rows are drawn 200 at a time.

import { LIST_COLUMN } from '@/components/layout/frames'
import { useMemo, useState, useRef } from 'react'
import { NavLink, useSearchParams } from 'react-router'
import { MoreHorizontal } from 'lucide-react'
import { useActiveSpace, useTags, useUrls } from '@/api/hooks'
import type { TagInfo } from '@/api/types'
import { ErrorState } from '@/components/common'
import { isLost } from '@/lib/failure'
import { ListSkeleton } from '@/components/skeletons'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { TagColorMenu, TAG_ATTR, useOpenTagColorMenu } from '@/components/TagColorMenu'
import { Button } from '@/components/ui/button'
import { ROW, ROW_DATE, ROW_ICON, ROW_LINK, ROW_LIST, ROW_LIST_OUT, ROW_MENU, ROW_ONE, ROW_TITLE } from '@/lib/listRow'
import { tagDot } from '@/lib/tagColors'
import { relativeTime } from '@/lib/time'
import { touchField } from '@/lib/touch'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { lang, t } from '@/i18n'
import { Rows } from '@/components/ui/motion'

const SORTS = ['count', 'name', 'recent'] as const
type Sort = (typeof SORTS)[number]
const isSort = (v: unknown): v is Sort => SORTS.some((s) => s === v)

// Rows drawn at once.
const CHUNK = 200

const collator = new Intl.Collator(lang)

function sorted(tags: TagInfo[], sort: Sort): TagInfo[] {
  const by: Record<Sort, (a: TagInfo, b: TagInfo) => number> = {
    // The server's own order is by count, then name; keep it whatever the data's order.
    count: (a, b) => b.pages - a.pages || collator.compare(a.tag, b.tag),
    name: (a, b) => collator.compare(a.tag, b.tag),
    recent: (a, b) =>
      (Date.parse(b.updated ?? '') || 0) - (Date.parse(a.updated ?? '') || 0) || collator.compare(a.tag, b.tag),
  }
  return [...tags].sort(by[sort])
}

export default function TagsPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  const urls = useUrls()
  const { id: space, spaces } = useActiveSpace()
  const tags = useTags()
  const [params, setParams] = useSearchParams()
  const asked = params.get('sort')
  const sort: Sort = isSort(asked) ? asked : 'count'
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(CHUNK)
  useDocumentTitle(`${t.tags.title} · ${spaces.find((s) => s.id === space)?.name ?? space ?? ''} · ${t.appName}`)

  const all = useMemo(() => tags.data?.tags ?? [], [tags.data])
  const needle = search.trim().toLowerCase()
  const rows = useMemo(
    () => sorted(needle ? all.filter((x) => x.tag.toLowerCase().includes(needle)) : all, sort),
    [all, needle, sort],
  )

  let body
  if (tags.isPending) body = <ListSkeleton />
  else if (tags.isError && (!tags.data || !isLost(tags.error)))
    body = (
      <ErrorState place="list" error={tags.error} message={t.tags.loadFailed} onRetry={() => void tags.refetch()} />
    )
  else if (all.length === 0) body = <p className="py-16 text-center text-sm text-muted-foreground">{t.tags.empty}</p>
  else
    body = (
      <>
        <div className="flex flex-col gap-2 @md:flex-row @md:items-center">
          <input
            type="search"
            data-ghost-text=""
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setShown(CHUNK)
            }}
            placeholder={t.tags.search}
            aria-label={t.tags.search}
            className={`w-full shrink-0 rounded-md border border-input bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-search-cancel-button]:hidden @md:w-auto @md:min-w-0 @md:flex-1 ${touchField}`}
          />
          <div
            role="radiogroup"
            aria-label={t.tags.sortLabel}
            className="flex min-w-0 gap-1 rounded-lg bg-muted p-0.5 @md:shrink-0"
          >
            {SORTS.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={s === sort}
                onClick={() => setParams(s === 'count' ? {} : { sort: s }, { replace: true })}
                className={`h-8 min-w-0 flex-1 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none @md:flex-none focus-visible:ring-3 focus-visible:ring-ring/50 touch-hit-y ${s === sort ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {t.tags.sort[s]}
              </button>
            ))}
          </div>
        </div>
        <TagColorMenu colorOf={(tag) => all.find((x) => x.tag === tag)?.color}>
          <Rows aria-label={t.tags.title} className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
            {rows.slice(0, shown).map((x) => (
              <TagRow key={x.tag} info={x} to={urls.tag(x.tag)} />
            ))}
            {rows.length === 0 && <li className="px-2 py-4 text-sm text-muted-foreground">{t.tags.noMatch}</li>}
          </Rows>
        </TagColorMenu>
        {rows.length > shown && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => setShown((n) => n + CHUNK)}>
              {t.tags.showMore(Math.min(CHUNK, rows.length - shown))}
            </Button>
          </div>
        )}
      </>
    )

  return (
    <>
      <TopBar>
        <BarTitle icon={PAGE_ICONS.tags} of={heading}>
          {t.tags.title}
        </BarTitle>
        {tags.data && (
          <span className="pb-fade shrink-0 text-xs text-muted-foreground max-md:hidden">
            {t.tags.summary(all.length)}
          </span>
        )}
      </TopBar>
      <div className={`${LIST_COLUMN} space-y-4 pointer-coarse:space-y-3`}>
        <PageHeading ref={heading} counted note={tags.data && t.tags.summary(all.length)}>
          {t.tags.title}
        </PageHeading>
        {body}
      </div>
    </>
  )
}

// One tag in a line: its color, its name (which truncates), the time of its newest page where there is room, the count at
// the end, and the "…" of the menu. The line never grows wider than the screen.
function TagRow({ info, to }: { info: TagInfo; to: string }) {
  const openMenu = useOpenTagColorMenu()
  const swatch = tagDot(info.color)
  return (
    <li {...{ [TAG_ATTR]: info.tag }} className={`${ROW} ${ROW_ONE}`}>
      <NavLink to={to} className={ROW_LINK}>
        <span className={ROW_ICON}>
          <span
            role="img"
            aria-label={t.tags.colorSwatch(info.tag)}
            className="size-3 rounded-full ring-1 ring-foreground/15 transition-colors duration-fast"
            style={swatch ? { background: swatch } : undefined}
            data-empty={swatch ? undefined : 'true'}
          />
        </span>
        <span className={`flex-1 ${ROW_TITLE}`}>{info.tag}</span>
        {info.updated && (
          <span className={`${ROW_DATE} hidden @xl:block`}>{t.tags.updated(relativeTime(info.updated))}</span>
        )}
        <span className={ROW_DATE}>{t.tags.pages(info.pages)}</span>
      </NavLink>
      {openMenu && (
        <button
          type="button"
          aria-label={t.tags.more(info.tag)}
          onClick={(e) => openMenu(e.currentTarget)}
          className={`${ROW_MENU} flex items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50`}
        >
          <MoreHorizontal className="size-4" />
        </button>
      )}
    </li>
  )
}
