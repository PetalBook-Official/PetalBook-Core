import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { favoriteKey, useFavorites, useOrderFavorites, useRemoveFavorite } from '@/api/hooks'
import type { Favorite } from '@/api/types'
import { moved, shownFavorite } from '@/lib/favorites'
import { useOrderedList } from '@/lib/useOrderedList'
import { t } from '@/i18n'

// What the favorites of the space (the sidebar's group and the home page's block) share: the list, moving one
// (by dragging or by the keyboard) and clearing one that is gone.
export function useFavoriteList(enabled = true) {
  const list = useFavorites(enabled)
  const order = useOrderFavorites()
  const remove = useRemoveFavorite()
  const all: Favorite[] = useMemo(() => list.data?.items ?? [], [list.data])
  const items = useMemo(() => all.filter(shownFavorite), [all])
  const keys = useMemo(() => items.map(favoriteKey), [items])

  const reorder = useCallback(
    (from: number, to: number) => {
      const next = moved(items, from, to)
      if (!next) return
      // Not by the call's own `onError`: that is not called once another space is shown.
      // Those that are not shown are sent too, each in its place.
      let i = 0
      const whole = all.map((f) => (shownFavorite(f) ? next[i++] : { kind: f.kind, target: f.target }))
      order.mutateAsync(whole).catch(() => toast.error(t.fav.reorderFailed))
    },
    [all, items, order],
  )
  const { moveBy, dragProps, keyProps } = useOrderedList(keys, reorder, 'application/x-petalbook-favorite')
  const clear = (f: Favorite) => void remove.mutateAsync(f).catch(() => toast.error(t.fav.failed))

  return { list, items, moveBy, clear, dragProps, keyProps, busy: order.isPending }
}
