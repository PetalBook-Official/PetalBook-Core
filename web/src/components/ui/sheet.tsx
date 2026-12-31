import * as React from 'react'
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'
import { cn } from 'cn'

import { Button } from '@/components/ui/button'
import { XIcon } from 'lucide-react'
import { t } from '@/i18n'
import { useExitGhost, useExitOwner, type ExitOwner } from '@/components/ui/exitGhost'
import { trapTab } from '@/components/ui/focusTrap'
import { useSheetHeight } from '@/components/ui/sheetHeight'
import { CornerRoom, useHeadRoom } from '@/components/ui/layerHead'
import { useLayerEdges } from '@/lib/windowEdges'
import { useLayerPart } from '@/lib/backing'
import { useLayerRoot, type Asks } from '@/lib/layers'

function Sheet({ ...props }: SheetPrimitive.Root.Props & Asks) {
  return <SheetPrimitive.Root data-slot="sheet" {...useLayerRoot(props)} />
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({
  className,
  owner,
  rises,
  ...props
}: SheetPrimitive.Backdrop.Props & { owner?: ExitOwner; rises?: boolean }) {
  const scrim = useLayerPart('scrim', useExitGhost(owner))
  useLayerEdges()
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      ref={scrim}
      forceRender
      className={cn(
        'fixed inset-0 z-50 bg-black/10 transition-opacity duration-slow ease-move data-ending-style:duration-base data-ending-style:ease-leave data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs',
        rises && 'pb-rise-ground',
        className,
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = 'right',
  showCloseButton = true,
  onKeyDown,
  ref,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: 'top' | 'right' | 'bottom' | 'left'
  showCloseButton?: boolean
}) {
  const owner = useExitOwner()
  const ghost = useExitGhost(owner, true)
  const popup = useLayerPart('popup', useSheetHeight(ref ?? ghost))
  // From the bottom of the window (sheets.css); from the other sides it is a panel: on a wide window it slides a little
  // and fades.
  const rises = side === 'bottom'
  return (
    <SheetPortal>
      <SheetOverlay owner={owner} rises={rises} />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        ref={popup}
        data-side={side}
        className={cn(
          'group/depth @container/sheet fixed z-50 flex flex-col gap-4 bg-popover text-sm text-popover-foreground duration-slow data-nested-dialog-open:brightness-75 ease-move data-ending-style:duration-base data-ending-style:ease-leave data-ending-style:opacity-0 data-starting-style:opacity-0 data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm',
          // On a phone a panel from a side goes its whole width, in one piece and never see-through; its ground fades.
          'max-md:data-ending-style:opacity-100 max-md:data-starting-style:opacity-100 max-md:data-[side=left]:data-starting-style:translate-x-[calc(-100%-1rem)] max-md:data-[side=left]:data-ending-style:translate-x-[calc(-100%-1rem)] max-md:data-[side=right]:data-starting-style:translate-x-[calc(100%+1rem)] max-md:data-[side=right]:data-ending-style:translate-x-[calc(100%+1rem)]',
          rises && 'pb-rise',
          className,
        )}
        {...props}
        // What it is, whatever `data-slot` the caller gives it (edges.css).
        data-layer="sheet"
        onKeyDown={(e) => {
          onKeyDown?.(e)
          trapTab(e)
        }}
      >
        {children}
        {showCloseButton && (
          <CornerRoom>
            <SheetPrimitive.Close
              data-slot="sheet-close"
              render={<Button variant="ghost" className="absolute top-3 right-(--press-side)" size="icon-sm" />}
            >
              <XIcon />
              <span className="sr-only">{t.common.close}</span>
            </SheetPrimitive.Close>
          </CornerRoom>
        )}
      </SheetPrimitive.Popup>
    </SheetPortal>
  )
}

function SheetHeader({ className, ref, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-header"
      ref={useHeadRoom(ref)}
      className={cn(
        'pb-fade-under sticky top-0 z-10 flex shrink-0 flex-col gap-0.5 bg-popover p-4 [--fade-ground:var(--popover)]',
        className,
      )}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn('mt-auto flex flex-col gap-(--press-gap) px-(--foot-side) pt-4 pb-(--foot-under)', className)}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn('font-heading text-base font-medium text-foreground', className)}
      {...props}
    />
  )
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription }
