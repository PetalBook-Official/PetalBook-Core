import type { ComponentProps } from 'react'
import { cn } from 'cn'

// The one radio button of the app: a real `<input type="radio">` and nothing around it, as the checkbox beside it
// (components/ui/checkbox). Its look is the utility `pb-radio` (index.css); a class given here is for its place only.
export function Radio({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return <input data-slot="radio" {...props} type="radio" className={cn('pb-radio', className)} />
}
