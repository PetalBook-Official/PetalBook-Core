import { useState } from 'react'
import type { SpaceIcon } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { cn } from 'cn'

// A space's icon (docs/api.md, "A space's icon"): an emoji, a Lucide icon in the text colour, or the image the space
// has, drawn in a rounded square so it reads as a small picture, not a person's round avatar. A space with none draws
// nothing (the name stands alone, as it always has); so does an image that cannot be loaded. `className` gives the size
// (`size-5`), as for a folder's icon.
export function SpaceMark({ icon, className = 'size-5' }: { icon: SpaceIcon | null | undefined; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  if (!icon) return null
  if ('url' in icon) {
    if (broken === icon.url) return null
    return (
      <img
        src={icon.url}
        alt=""
        loading="lazy"
        decoding="async"
        data-slot="space-icon"
        onError={() => setBroken(icon.url)}
        className={cn('shrink-0 rounded-md bg-muted object-cover', className)}
      />
    )
  }
  const text = 'emoji' in icon ? icon.emoji : icon.icon
  return (
    <span data-slot="space-icon" className="inline-flex shrink-0">
      <PageIcon icon={text} className={className} />
    </span>
  )
}
