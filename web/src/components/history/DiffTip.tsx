import { useEffect, useState, type RefObject } from 'react'
import { Tooltip, TooltipContent } from '@/components/ui/tooltip'

// What a change was before, or who made it, beside where the mouse rests: on what changed or on the line beside it.
export function DiffTip({ root }: { root: RefObject<HTMLElement | null> }) {
  const [at, setAt] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const on = (e.target as Element).closest<HTMLElement>('[data-tip]')
      // (Its words stay in it while it goes.)
      if (on) setAt(on)
      setOpen(on !== null)
    }
    const away = () => setOpen(false)
    el.addEventListener('pointerover', over)
    el.addEventListener('pointerleave', away)
    return () => {
      el.removeEventListener('pointerover', over)
      el.removeEventListener('pointerleave', away)
    }
  }, [root])
  return (
    <Tooltip open={open && !!at?.isConnected} onOpenChange={(next) => !next && setOpen(false)}>
      <TooltipContent anchor={at} align="start">
        {at?.dataset.tip}
      </TooltipContent>
    </Tooltip>
  )
}
