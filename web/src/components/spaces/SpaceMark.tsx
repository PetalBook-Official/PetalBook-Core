import { useState, type ReactNode } from 'react'
import { ownAddress } from '@/api/client'
import type { SpaceIcon } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { cn } from 'cn'

// A space's icon (docs/api.md, "A space's icon"): an emoji, a Lucide icon (in one of the eight colors, or the color of the text), or the image the space
// has, drawn in a rounded square so it reads as a small picture, not a person's round avatar. A space with none draws
// nothing (the name stands alone, as it always has); so does an image that cannot be loaded. `className` gives the size:
// that of the other icons beside it, 16 px next to a name of 14 px, and 18 px (ROW_MARK) in a list's row.
export function SpaceMark({
  icon,
  className = 'size-4',
  fallback = null,
}: {
  icon: SpaceIcon | null | undefined
  className?: string
  // What stands there in place of nothing, in a list where every row has an icon.
  fallback?: ReactNode
}) {
  const [broken, setBroken] = useState<string | null>(null)
  if (!icon) return fallback
  if ('url' in icon) {
    if (broken === icon.url) return fallback
    // The corners go with the size: a fixed radius makes a circle of a small one.
    return (
      <img
        src={ownAddress(icon.url)}
        alt=""
        loading="lazy"
        decoding="async"
        data-slot="space-icon"
        onError={() => setBroken(icon.url)}
        className={cn('shrink-0 rounded-[22%] bg-muted object-cover', className)}
      />
    )
  }
  const text = 'emoji' in icon ? icon.emoji : icon.icon
  // Only an icon has a color; the name of one that is not among the eight is drawn in the color of the text.
  const color = 'icon' in icon ? icon.color : undefined
  return (
    <span data-slot="space-icon" className="inline-flex shrink-0">
      <PageIcon icon={text} color={color} className={className} />
    </span>
  )
}
