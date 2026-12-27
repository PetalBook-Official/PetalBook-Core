import { useLayoutEffect, useRef, type ComponentProps, type CSSProperties, type Ref } from 'react'
import { cn } from 'cn'

type Props = Omit<ComponentProps<'input'>, 'type'> & {
  // Some of what the box stands for is on: a bar in place of the tick.
  indeterminate?: boolean
  // Round and in this color (a CSS color), larger: the tick that is also the key of a chart's part.
  disc?: string
}

function give<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === 'function') ref(node)
  else if (ref) ref.current = node
}

// The one checkbox of the app: a real `<input type="checkbox">` and nothing around it, so the keyboard, the form and the
// screen reader have what they always had, and a label may hold it as its direct child (the 44 px safety net of index.css
// finds it there). Its look is the utility `pb-check` (index.css); a class given here is for its place only.
export function Checkbox({ indeterminate = false, disc, className, style, ref, ...props }: Props) {
  const node = useRef<HTMLInputElement>(null)
  // The browser has no attribute for it. A click sets it back, so it is written after every render.
  useLayoutEffect(() => {
    if (node.current) node.current.indeterminate = indeterminate
  })
  return (
    <input
      data-slot="checkbox"
      {...props}
      ref={(el) => {
        node.current = el
        give(ref, el)
      }}
      type="checkbox"
      aria-checked={indeterminate ? 'mixed' : undefined}
      style={disc ? ({ '--disc': disc, ...style } as CSSProperties) : style}
      className={cn('pb-check', disc && 'pb-check-disc', className)}
    />
  )
}
