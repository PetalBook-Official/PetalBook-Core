import { useState } from 'react'
import { NavLink, useLocation } from 'react-router'
import { ChevronDown, ChevronRight, FileText, Folder, Star, Table2 } from 'lucide-react'
import { favoriteKey, useCanFavorite, useUrls } from '@/api/hooks'
import type { Favorite } from '@/api/types'
import { Reveal } from '@/components/ui/motion'
import { SortKeys, SortLive, type Sorting } from '@/components/ui/sortable'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { favoriteHref, favoriteName, knownKind } from '@/lib/favorites'
import { t } from '@/i18n'
import { ClearFavorite } from './ClearFavorite'
import { useFavoriteList } from './useFavoriteList'

const OPEN_KEY = 'pb.favorites.open'

export const KIND_ICON = { page: FileText, folder: Folder, view: Table2 } as const

// How many are shown until the rest is asked for; one more is simply there, for the row that would say so.
const FIRST = 8

function loadOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== 'closed'
  } catch {
    return true
  }
}

// The sidebar's "Favorites": the same list as the home page's block, in the person's own order. A row is dragged to its
// place, or moved with Alt and an arrow (components/ui/sortable); one that is gone says so and has a clear button.
// Nothing is drawn until there is a favorite, and the group folds away. It has no scroll of its own, the sidebar has one:
// of many the first few are shown, and the one of the page that is open, until all of them are asked for.
export function SidebarFavorites() {
  const allowed = useCanFavorite()
  const [open, setOpen] = useState(loadOpen)
  const [whole, setWhole] = useState(false)
  const urls = useUrls()
  const { pathname, search } = useLocation()
  const isActive = (f: Favorite) => favoriteHref(f, urls) === pathname + search
  const { items, shown, sorting, clear } = useFavoriteList(allowed, (items) =>
    whole || items.length <= FIRST + 1 ? items : items.filter((f, i) => i < FIRST || isActive(f)),
  )
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY, o ? 'closed' : 'open')
      } catch {
        // Not kept: it folds for this visit only.
      }
      return !o
    })
  // It comes once it is read, or with the first star, and takes its room then.
  return (
    <Reveal edge open={allowed && items.length > 0} className="shrink-0">
      <SidebarGroup data-slot="sidebar-favorites">
        <SidebarGroupLabel
          render={
            <button
              type="button"
              aria-expanded={open}
              aria-label={open ? t.fav.collapse : t.fav.expand}
              onClick={toggle}
            />
          }
          className="cursor-pointer hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
        >
          <Star className="mr-1.5 size-3.5" />
          {t.fav.title}
          <ChevronRight
            className={`ml-auto size-3.5 transition-transform duration-base ease-move ${open ? 'rotate-90' : ''}`}
          />
        </SidebarGroupLabel>
        <Reveal open={open}>
          <SidebarGroupContent>
            <SidebarMenu aria-label={t.fav.section} still={sorting.still}>
              {shown.map((f) => (
                <Row
                  key={favoriteKey(f)}
                  f={f}
                  href={favoriteHref(f, urls)}
                  active={isActive(f)}
                  sorting={sorting}
                  clear={clear}
                />
              ))}
            </SidebarMenu>
            {items.length > FIRST + 1 && (
              <SidebarMenuButton
                data-slot="favorites-all"
                aria-expanded={whole}
                onClick={() => setWhole((w) => !w)}
                className="mt-1 text-muted-foreground pointer-coarse:mt-0"
              >
                <ChevronDown className={`transition-transform duration-base ease-move ${whole ? 'rotate-180' : ''}`} />
                <span className="truncate">{whole ? t.fav.showFewer : t.fav.showAll(items.length)}</span>
              </SidebarMenuButton>
            )}
            <SortLive sorting={sorting} />
          </SidebarGroupContent>
        </Reveal>
      </SidebarGroup>
    </Reveal>
  )
}

function Row({
  f,
  href,
  active,
  sorting,
  clear,
}: {
  f: Favorite
  href: string | null
  active: boolean
  sorting: Sorting
  clear: (f: Favorite) => void
}) {
  const Icon = knownKind(f) ? KIND_ICON[f.kind] : Star
  const plain = href === null && !f.missing
  const name = favoriteName(f)
  const key = favoriteKey(f)
  // Room for the button at the end, which is 44 px wide on a touch screen; as tall as the links around it.
  const room = 'pr-8 pointer-coarse:h-11 pointer-coarse:pr-12'
  return (
    <SidebarMenuItem data-favorite={key} {...sorting.itemProps(key)}>
      {href ? (
        <SidebarMenuButton
          isActive={active}
          render={<NavLink to={href} />}
          title={f.kind === 'view' && f.of ? t.fav.view(f.of) : name}
        >
          <Icon />
          <span className="truncate">{name}</span>
        </SidebarMenuButton>
      ) : plain ? (
        <SidebarMenuButton render={<span tabIndex={0} />} title={name} className={room}>
          <Icon />
          <span className="truncate">{name}</span>
        </SidebarMenuButton>
      ) : (
        <SidebarMenuButton
          render={<span role="link" aria-disabled="true" tabIndex={0} />}
          title={t.fav.missingHelp}
          className={`${room} text-muted-foreground`}
        >
          <Icon />
          <span className="truncate">{name}</span>
          <span className="shrink-0 rounded bg-muted px-1 text-[0.65rem]">{t.fav.missing}</span>
        </SidebarMenuButton>
      )}
      <SortKeys sorting={sorting} id={key} />
      {!href && (
        <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center">
          <ClearFavorite favorite={f} onClear={clear} />
        </div>
      )}
    </SidebarMenuItem>
  )
}
