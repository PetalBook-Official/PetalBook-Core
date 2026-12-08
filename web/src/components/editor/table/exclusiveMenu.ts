import { useCallback, useEffect, useId, useState } from 'react'

// The table menus (the grips at the table's edges and the toolbar's Table button) are never open together: opening
// one closes the others. Each menu takes its open state from here.
const opened = new EventTarget()

export function useExclusiveMenu(onChange?: (open: boolean) => void) {
  const id = useId()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) setOpen(false)
    }
    opened.addEventListener('open', on)
    return () => opened.removeEventListener('open', on)
  }, [id])
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (next) opened.dispatchEvent(new CustomEvent('open', { detail: id }))
      setOpen(next)
      onChange?.(next)
    },
    [id, onChange],
  )
  return { open, onOpenChange }
}
