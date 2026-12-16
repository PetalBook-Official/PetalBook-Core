import * as React from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from 'cn'

// The width of a select is the width of the box that holds both the border and the chevron. A class that sets it
// (w-*, min-w-*, max-w-*, with any variant) is taken from `className` to that box: left on the <select> it would size
// the bordered field alone, under a box that is still full width, and the chevron would sit outside the border.
const WIDTH = /^(?:[^:[]+:|\[[^\]]*\]:)*-?(?:min-|max-)?w-/

function splitWidth(className: string | undefined) {
  const box: string[] = []
  const rest: string[] = []
  for (const c of (className ?? '').split(/\s+/).filter(Boolean)) (WIDTH.test(c) ? box : rest).push(c)
  return { box: box.join(' '), rest: rest.join(' ') }
}

/** A native <select> in the style of Input; fast, accessible and fine for short lists. Its width classes size the whole control. */
function NativeSelect({
  className,
  wrapperClassName,
  children,
  ...props
}: React.ComponentProps<'select'> & { wrapperClassName?: string }) {
  const { box, rest } = splitWidth(className)
  return (
    <div className={cn('relative w-full', box, wrapperClassName)}>
      <select
        data-slot="native-select"
        className={cn(
          'h-8 pointer-coarse:min-h-11 w-full min-w-0 appearance-none rounded-lg border border-input bg-transparent py-1 pr-8 pl-2.5 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 md:text-sm pointer-coarse:text-base! dark:bg-input/30 dark:[&>option]:bg-popover',
          rest,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}

export { NativeSelect }
