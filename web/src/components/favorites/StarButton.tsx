import { Star } from 'lucide-react'
import { toast } from 'sonner'
import { useAddFavorite, useCanFavorite, useFavorite, useRemoveFavorite } from '@/api/hooks'
import type { FavoriteRef } from '@/api/types'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'

// Adds a page, a folder or a view to the favorites and takes it off again.
export function useToggleFavorite(ref: FavoriteRef | null) {
  const current = useFavorite(ref)
  const add = useAddFavorite()
  const remove = useRemoveFavorite()
  const on = current !== undefined
  const toggle = () => {
    if (!ref) return
    const fail = (e: unknown) =>
      void toast.error(e instanceof ApiError && e.code === 'invalid' ? e.message : t.fav.failed)
    // The promise, not the callbacks of `mutate`: another bar may have taken this one's place before the answer.
    const done = on ? remove.mutateAsync(ref) : add.mutateAsync(ref)
    done.then(() => toast.success(on ? t.fav.removed : t.fav.added), fail)
  }
  return { on, toggle, busy: add.isPending || remove.isPending }
}

// The star in the top bar of a page, and by a saved view: pressed when it is a favorite.
// `className` gives it another size or look where it stands (the editor's top bar makes it a 40 px bordered button).
export function StarButton({
  target,
  labels,
  className,
}: {
  target: FavoriteRef
  labels: { add: string; remove: string }
  className?: string
}) {
  const allowed = useCanFavorite()
  const { on, toggle, busy } = useToggleFavorite(allowed ? target : null)
  if (!allowed) return null
  const label = on ? labels.remove : labels.add
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={className}
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={busy}
      onClick={toggle}
      data-slot="favorite-star"
    >
      {/* (`none` is no color to go over from.) */}
      <Star
        className={`transition-[fill,color] duration-base motion-reduce:transition-none ${on ? 'fill-amber-400 text-amber-500' : 'fill-transparent'}`}
      />
    </Button>
  )
}
