import * as React from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { cn } from 'cn'
import {
  gapFrom,
  TriggerContext,
  placedBy,
  useEdgeRoom,
  useTriggerPlace,
  useTriggerRef,
  useUnderBar,
} from './floatingGap'
import { useLayerPart } from '@/lib/backing'
import { useSheetHeight } from '@/components/ui/sheetHeight'
import { useLayerRoot } from '@/lib/layers'

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  const place = useTriggerPlace()
  return (
    <TriggerContext value={place}>
      <PopoverPrimitive.Root data-slot="popover" {...useLayerRoot(props)} />
    </TriggerContext>
  )
}

function PopoverTrigger({ ref, ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" ref={useTriggerRef(ref)} {...props} />
}

// (Asked for the edges only while it is open. What is closed is drawn anew too as a keyboard comes, and the answer costs a
// layout of the page.)
function Positioner({ from, ...props }: PopoverPrimitive.Positioner.Props & { from: () => Element | null }) {
  const [method] = React.useState(() => placedBy(from()))
  return <PopoverPrimitive.Positioner collisionPadding={useEdgeRoom()} positionMethod={method} {...props} />
}

function PopoverContent({
  className,
  align = 'center',
  alignOffset = 0,
  side = 'bottom',
  sideOffset,
  contain = true,
  anchor,
  ref,
  collisionAvoidance,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    'align' | 'alignOffset' | 'side' | 'sideOffset' | 'anchor' | 'collisionAvoidance'
  > & {
    // The popover is a container (`@container/popover`): what is in it lays out by its width, as it does by the width
    // of the page or a dialog elsewhere, since a portal is outside every other container. A popover as wide as its
    // content (`w-auto`) cannot be one (a container does not take its width from what is in it): it says false.
    contain?: boolean
  }) {
  const popup = useLayerPart('popup', useSheetHeight(ref))
  const place = React.useContext(TriggerContext)
  // Where it opens from: the element it is anchored to, or else its trigger.
  const from = () => {
    const at = typeof anchor === 'function' ? anchor() : anchor
    const element = at && 'current' in at ? at.current : at
    return element instanceof Element ? element : (place?.get() ?? null)
  }
  const underBar = useUnderBar(() => place?.get() ?? from())
  return (
    <PopoverPrimitive.Portal>
      <Positioner
        ref={underBar}
        from={from}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset ?? (({ side }) => gapFrom(from(), side))}
        anchor={anchor}
        collisionAvoidance={collisionAvoidance}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          ref={popup}
          className={cn(
            // Never taller than the room beside its trigger: a long list scrolls inside. Not the one-line bars
            // (`contain={false}`), whose buttons' tap areas reach past their edge.
            contain &&
              '@container/popover max-h-(--available-height) overflow-x-hidden overflow-y-auto overscroll-contain',
            'z-50 flex w-72 max-w-(--available-width) origin-(--transform-origin) flex-col gap-2.5 rounded-(--popover-radius) bg-popover p-(--popover-pad) text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-fast ease-enter data-closed:ease-out data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
            // Short of room under the top bar it is a sheet (ui/floatingGap).
            'in-data-bar-sheet:pb-rise',
            className,
          )}
          {...props}
        />
      </Positioner>
    </PopoverPrimitive.Portal>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="popover-header" className={cn('flex flex-col gap-0.5 text-sm', className)} {...props} />
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return <PopoverPrimitive.Title data-slot="popover-title" className={cn('font-medium', className)} {...props} />
}

function PopoverDescription({ className, ...props }: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn('text-muted-foreground', className)}
      {...props}
    />
  )
}

export { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger }
