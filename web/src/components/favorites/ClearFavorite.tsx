import { X } from 'lucide-react'
import type { Favorite } from '@/api/types'
import { favoriteName } from '@/lib/favorites'
import { touchHitTall } from '@/lib/touch'
import { t } from '@/i18n'

// The button at the end of a favorite that is gone, or leads nowhere here: take it off.
export function ClearFavorite({ favorite, onClear }: { favorite: Favorite; onClear: (f: Favorite) => void }) {
  const name = favoriteName(favorite)
  return (
    <button
      type="button"
      data-fav-action="clear"
      aria-label={favorite.missing ? t.fav.clearLabel(name) : t.fav.removeLabel(name)}
      title={favorite.missing ? t.fav.clear : t.fav.remove}
      onClick={() => onClear(favorite)}
      className={`flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 ${touchHitTall}`}
    >
      <X className="size-3.5" />
    </button>
  )
}
