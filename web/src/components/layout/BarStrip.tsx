import { useImperativeHandle, useRef, type ComponentProps } from 'react'
import { useScrolledUnder, type Under } from '@/lib/scrolledUnder'

// A row at the top of what scrolls, under the top bar or at the head of a pane: with a line under it for a mouse, and for a
// finger none, but a fade of what goes under it (bars.css).
export function BarStrip({ under, className = '', ref, ...props }: ComponentProps<'div'> & { under: Under }) {
  const strip = useRef<HTMLDivElement>(null)
  useScrolledUnder(strip, under)
  useImperativeHandle(ref, () => strip.current!, [])
  return <div ref={strip} {...props} className={`bar-strip border-b ${className}`} />
}

// Buttons of the top bar that belong together. To a mouse it is not there (`contents`): each is a box of the bar's own row.
// On a touch screen they share one floating ground.
export function BarGroup({ className = '', ...props }: ComponentProps<'div'>) {
  return <div data-slot="bar-group" {...props} className={`bar-group contents ${className}`} />
}
