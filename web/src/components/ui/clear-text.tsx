import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Eraser, Undo2 } from 'lucide-react'
import { follow, spotOf, type Spot } from '@/components/ui/arrive'
import { Button } from '@/components/ui/button'
import { motionOk } from '@/lib/motion'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

// Empties a field of many lines, where a long text takes long to delete. Until something is written again the same button
// brings the text back: nothing is asked, and nothing covers the keyboard. It keeps its room while there is nothing to
// clear, so what is beside it stays where it is. It is one of a pair with the button that saves, as Cancel is in a dialog;
// `icon`: only its picture, where it stands beside others of its kind.
export function ClearText({
  value,
  onChange,
  field,
  disabled,
  icon,
}: {
  value: string
  onChange: (value: string) => void
  field: RefObject<HTMLTextAreaElement | null>
  disabled?: boolean
  icon?: boolean
}) {
  const [cleared, setCleared] = useState('')
  if (value !== '' && cleared !== '') setCleared('')
  const back = value === '' && cleared !== ''

  // What is below the field goes along with its height.
  const spot = useRef<Spot | null>(null)
  useLayoutEffect(() => {
    if (spot.current) follow(spot.current)
    spot.current = null
  }, [value])

  const press = () => {
    const el = field.current?.closest('[data-slot=multi-line]')
    spot.current = el && motionOk() ? spotOf(el) : null
    setCleared(back ? '' : value)
    onChange(back ? cleared : '')
  }
  const Picture = back ? Undo2 : Eraser
  const words = back ? t.capture.undoClear : t.capture.clear
  return (
    <Button
      type="button"
      variant={icon ? 'ghost' : 'outline'}
      size={icon ? 'icon' : 'sm'}
      disabled={disabled}
      aria-label={icon ? words : undefined}
      title={icon ? words : undefined}
      // The press leaves the focus, and the keyboard, with the field.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={press}
      className={cn(
        'transition-[opacity,visibility,background-color,color] duration-fast motion-reduce:transition-none',
        // As wide with the one word as with the other.
        !icon && 'min-w-18',
        value === '' && !back && 'invisible opacity-0',
      )}
    >
      {icon ? <Picture /> : words}
    </Button>
  )
}
