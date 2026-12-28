import { useLayoutEffect, useRef } from 'react'
import { ImageOff } from 'lucide-react'
import { cn } from 'cn'
import { touchHeight } from '@/lib/touch'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'
import { useKeptPicture } from '@/hooks/use-kept-picture'
import { comesIn } from '@/lib/brokenPicture'

// The page's cover across the top of its column, under the toolbar and above the title: as wide as the column (not the
// text), and scrolled away with the page. Its height is fixed for the width it has, so nothing moves when the picture
// arrives, or when it cannot be shown (the strip stays, and says so). The picture is decoration: it has no text.
// With `write`, Change and Remove show on hover and focus, and always on a touch screen.
export function CoverBanner({
  src,
  peek,
  write,
  onChange,
  onRemove,
}: {
  // What the browser loads: a file of the space, or an address from elsewhere written by hand (loaded as written, like
  // a picture in the body; never on a card).
  src: string
  peek: boolean
  write: boolean
  onChange: () => void
  onRemove: () => void
}) {
  const cover = useKeptPicture(src)
  const broken = cover.failed
  const picture = useRef<HTMLImageElement>(null)
  // (Not again where the editor takes over from its placeholder: the picture is there by then.)
  useLayoutEffect(() => (picture.current ? comesIn(picture.current) : undefined), [src, broken])
  return (
    <div
      data-slot="cover-banner"
      className={cn(
        'group/cover relative w-full shrink-0 overflow-hidden border-b bg-muted',
        peek ? 'h-40 @xl/main:h-48' : 'h-40 @2xl/main:h-52 @5xl/main:h-60',
      )}
    >
      {broken ? (
        <div
          data-slot="cover-unavailable"
          className="flex size-full items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground"
        >
          <ImageOff className="size-4 shrink-0" aria-hidden />
          {t.cover.unavailable}
        </div>
      ) : (
        <img
          key={src}
          ref={picture}
          src={cover.src}
          alt=""
          decoding="async"
          draggable={false}
          onLoad={cover.onLoad}
          onError={cover.onError}
          className="size-full object-cover object-center"
        />
      )}
      {write && (
        <div
          className={cn(
            'absolute right-3 bottom-3 flex gap-2 opacity-0 transition-opacity [.group\\/cover:hover_&]:opacity-100 group-focus-within/cover:opacity-100 pointer-coarse:opacity-100',
            broken && 'opacity-100',
          )}
        >
          <button type="button" data-slot="cover-change" onClick={onChange} className={coverButton}>
            {onButton(t.cover.change)}
          </button>
          <button type="button" data-slot="cover-remove" onClick={onRemove} className={coverButton}>
            {t.cover.remove}
          </button>
        </div>
      )}
    </div>
  )
}

const coverButton = cn(
  'inline-flex items-center rounded-md border bg-background/90 px-3 text-sm font-medium shadow-sm backdrop-blur outline-none transition-colors hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/50',
  touchHeight,
  'touch-hit',
)
