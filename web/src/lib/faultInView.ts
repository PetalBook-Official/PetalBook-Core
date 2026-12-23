import { useLayoutEffect, type RefObject } from 'react'

// The first field a form finds wrong comes into view: the button that was pressed may stand under fields that are
// scrolled away. `faults` is a new object after each try.
export function useFaultInView(form: RefObject<HTMLElement | null>, faults: object) {
  useLayoutEffect(() => {
    if (Object.values(faults).some(Boolean))
      form.current?.querySelector('[aria-invalid="true"]')?.scrollIntoView?.({ block: 'center' })
  }, [form, faults])
}
