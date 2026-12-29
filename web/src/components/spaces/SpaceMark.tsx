import { useState, type ReactNode } from 'react'
import { Book } from 'lucide-react'
import { ownAddress } from '@/api/client'
import type { SpaceIcon } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { iconColorVar } from '@/lib/icons/colors'
import { cn } from 'cn'

// What stands for a space that has no icon, wherever every space shows one: a book in the quiet color, not the product's
// logo, which would be there once for each of them.
export function PlainSpace({ className = 'size-4' }: { className?: string }) {
  return <Book aria-hidden="true" data-slot="space-plain" className={cn('shrink-0 text-muted-foreground', className)} />
}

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

// A space's mark where every space has one, in the space menu: its icon on a ground tinted with the icon's color, its
// picture filling the square, and the book on the quiet ground for a space with none. `large` is the one at the head of the menu.
export function SpaceTile({ icon, large = false }: { icon: SpaceIcon | null | undefined; large?: boolean }) {
  const box = large ? 'size-10 rounded-[11px]' : 'size-7 rounded-lg'
  const size = large ? 'size-5' : 'size-4'
  const plain = (
    <span data-slot="space-tile" className={cn('flex shrink-0 items-center justify-center bg-muted', box)}>
      <PlainSpace className={size} />
    </span>
  )
  if (!icon) return plain
  if ('url' in icon) return <SpaceMark icon={icon} className={box} fallback={plain} />
  const color = 'icon' in icon ? iconColorVar(icon.color) : undefined
  return (
    <span
      data-slot="space-tile"
      className={cn('flex shrink-0 items-center justify-center bg-muted', large ? 'text-xl' : 'text-base', box)}
      style={color ? { background: `color-mix(in oklab, ${color} 14%, transparent)` } : undefined}
    >
      <SpaceMark icon={icon} className={size} />
    </span>
  )
}
