import { Link } from 'react-router'
import { Star } from 'lucide-react'
import { favoriteKey, useCanFavorite, useSpaceId, useUrls } from '@/api/hooks'
import type { Favorite } from '@/api/types'
import { FavoriteActions } from '@/components/favorites/FavoriteActions'
import { UnsentMark } from '@/components/files/UnsentMark'
import { KIND_ICON } from '@/components/favorites/SidebarFavorites'
import { useFavoriteList } from '@/components/favorites/useFavoriteList'
import { Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { favoriteHref, favoriteName, knownKind } from '@/lib/favorites'
import { ROW, ROW_ICON, ROW_LINK, ROW_LIST_OUT, ROW_ONE, ROW_SECOND, ROW_TITLE, ROW_UNTITLED } from '@/lib/listRow'
import { t } from '@/i18n'
import { th } from '@/i18n/home'

// The person's own favorites, in their order (the same list and the same moves as in the sidebar).
export function HomeFavorites() {
  const allowed = useCanFavorite()
  const { list, items, moveBy, clear, dragProps, keyProps } = useFavoriteList(allowed)
  const urls = useUrls()
  const space = useSpaceId()
  // Not a member: no star anywhere, so no list and no hint about stars.
  if (!allowed) return null
  if (list.isPending) return <Skeleton className="h-16 w-full" />
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{th.favorites.empty}</p>
  return (
    <Rows className={`grid grid-cols-1 gap-x-4 gap-y-px @xl:grid-cols-2 ${ROW_LIST_OUT}`} aria-label={t.fav.section}>
      {items.map((f, i) => (
        <Item
          key={favoriteKey(f)}
          f={f}
          space={space}
          index={i}
          count={items.length}
          href={favoriteHref(f, urls)}
          moveBy={moveBy}
          clear={clear}
          drag={dragProps(favoriteKey(f))}
          keys={keyProps(favoriteKey(f))}
        />
      ))}
    </Rows>
  )
}

function Item({
  f,
  space,
  index,
  count,
  href,
  moveBy,
  clear,
  drag,
  keys,
}: {
  f: Favorite
  space: string
  index: number
  count: number
  href: string | null
  moveBy: (key: string, delta: number) => void
  clear: (f: Favorite) => void
  drag: object
  keys: object
}) {
  const Icon = knownKind(f) ? KIND_ICON[f.kind] : Star
  const plain = href === null && !f.missing
  const name = favoriteName(f)
  const body = (
    <>
      <span className={ROW_ICON}>
        <Icon />
      </span>
      <span className={f.missing ? ROW_UNTITLED : ROW_TITLE}>{name}</span>
      {f.kind === 'page' && !f.missing && <UnsentMark space={space} page={f.target} short />}
      {f.kind === 'view' && f.of && !f.missing && <span className={ROW_SECOND}>{f.of}</span>}
      {f.missing && (
        <span className="shrink-0 rounded bg-muted px-1 text-[0.65rem] text-muted-foreground">{t.fav.missing}</span>
      )}
    </>
  )
  return (
    <li className={`group/fav ${ROW} ${ROW_ONE}`} data-favorite={favoriteKey(f)} {...drag}>
      {href ? (
        <Link to={href} className={ROW_LINK} {...keys}>
          {body}
        </Link>
      ) : plain ? (
        <span
          tabIndex={0}
          className={`${ROW_LINK} rounded-lg focus-visible:ring-2 focus-visible:ring-ring/50`}
          {...keys}
        >
          {body}
        </span>
      ) : (
        <span
          role="link"
          aria-disabled="true"
          tabIndex={0}
          title={t.fav.missingHelp}
          className={`${ROW_LINK} rounded-lg focus-visible:ring-2 focus-visible:ring-ring/50`}
          {...keys}
        >
          {body}
        </span>
      )}
      <FavoriteActions favorite={f} nowhere={plain} index={index} count={count} onMove={moveBy} onClear={clear} />
    </li>
  )
}
