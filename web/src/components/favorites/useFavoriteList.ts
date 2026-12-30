import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { favoriteKey, useFavorites, useOrderFavorites, useRemoveFavorite } from '@/api/hooks'
import type { Favorite } from '@/api/types'
import { useSortable } from '@/components/ui/sortable'
import { favoriteName, shownFavorite } from '@/lib/favorites'
import { t } from '@/i18n'

// What the favorites of the space (the sidebar's group and the home page's block) share: the list, putting it in order
// and clearing one that is gone. `pick`: which of them are on the screen, when that is not all.
export function useFavoriteList(enabled = true, pick?: (items: Favorite[]) => Favorite[]) {
  const list = useFavorites(enabled)
  const order = useOrderFavorites()
  const remove = useRemoveFavorite()
  const all: Favorite[] = useMemo(() => list.data?.items ?? [], [list.data])
  const items = useMemo(() => all.filter(shownFavorite), [all])
  const shown = pick ? pick(items) : items
  const byKey = new Map(shown.map((f) => [favoriteKey(f), f]))

  // Those that are not on the screen are sent too, each in its place.
  const reorder = (seq: string[]) => {
    const moved = new Set(seq)
    let i = 0
    const whole = all.map((f) => {
      const key = favoriteKey(f)
      const { kind, target } = moved.has(key) ? byKey.get(seq[i++]!)! : f
      return { kind, target }
    })
    // Not by the call's own `onError`: that is not called once another space is shown.
    return order.mutateAsync(whole).catch(() => toast.error(t.fav.reorderFailed))
  }
  const sorting = useSortable({
    ids: shown.map(favoriteKey),
    nameOf: (key) => (byKey.has(key) ? favoriteName(byKey.get(key)!) : ''),
    onChange: reorder,
  })
  const clear = useCallback(
    (f: Favorite) => void remove.mutateAsync(f).catch(() => toast.error(t.fav.failed)),
    [remove],
  )

  return { list, items, shown: sorting.ids.flatMap((k) => byKey.get(k) ?? []), sorting, clear }
}
