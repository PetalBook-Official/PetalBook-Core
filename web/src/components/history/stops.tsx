import { useCallback, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { touchHit } from '@/lib/touch'
import { changeStops } from './DiffView'

// Going from one change of a comparison to the next.
export function useStops(editor: number | null = null) {
  const [stops, setStops] = useState<HTMLElement[][]>([])
  const [at, setAt] = useState(-1)
  const drawn = useCallback(
    (root: HTMLElement | null) => {
      setStops(root ? changeStops(root, editor) : [])
      setAt(-1)
    },
    [editor],
  )
  // Returns the change it went to.
  const goTo = (delta: 1 | -1): HTMLElement | null => {
    if (stops.length === 0) return null
    const next = at < 0 ? (delta > 0 ? 0 : stops.length - 1) : (at + delta + stops.length) % stops.length
    for (const group of stops) for (const el of group) el.classList.remove('pb-diff-current')
    for (const el of stops[next]) el.classList.add('pb-diff-current')
    stops[next][0].scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
    setAt(next)
    return stops[next][0]
  }
  return { count: stops.length, at, drawn, goTo }
}

export function StopButtons({ onGo }: { onGo: (delta: 1 | -1) => void }) {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={touchHit}
        onClick={() => onGo(-1)}
        aria-label={t.history.prevChange}
        title={t.history.prevChange}
      >
        <ChevronUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={touchHit}
        onClick={() => onGo(1)}
        aria-label={t.history.nextChange}
        title={t.history.nextChange}
      >
        <ChevronDown />
      </Button>
    </>
  )
}
