'use client'

import * as React from 'react'
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { cn } from 'cn'

import { Button } from '@/components/ui/button'
import { useExitGhost } from '@/components/ui/exitGhost'
import { trapTab } from '@/components/ui/focusTrap'
import { useSheetHeight } from '@/components/ui/sheetHeight'
import { headGround, useHeadRoom } from '@/components/ui/layerHead'
import { useLayerEdges } from '@/lib/windowEdges'
import { useLayerPart } from '@/lib/backing'
import { useLayerRoot, type Asks } from '@/lib/layers'

function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props & Pick<Asks, 'busy'>) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...useLayerRoot(props)} />
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
  return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
}

function AlertDialogPortal({ ...props }: AlertDialogPrimitive.Portal.Props) {
  return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />
}

// `sheet`: on a phone what lies on it is a sheet, and it fades along with that.
function AlertDialogOverlay({ className, sheet, ...props }: AlertDialogPrimitive.Backdrop.Props & { sheet?: boolean }) {
  useLayerEdges()
  const scrim = useLayerPart('scrim', useExitGhost())
  return (
    <AlertDialogPrimitive.Backdrop
      data-slot="alert-dialog-overlay"
      ref={scrim}
      forceRender
      className={cn(
        'fixed inset-0 isolate z-50 bg-black/10 duration-base ease-enter data-closed:duration-fast data-closed:ease-out supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0',
        sheet && 'max-sm:pb-rise-ground',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogContent({
  className,
  size = 'default',
  sheet = false,
  onKeyDown,
  ref,
  ...props
}: AlertDialogPrimitive.Popup.Props & {
  size?: 'default' | 'sm'
  // On a phone it rises from the bottom edge instead of standing in the middle (as DialogContent's).
  sheet?: boolean
}) {
  const ghost = useExitGhost()
  const height = useSheetHeight(ref ?? ghost)
  const popup = useLayerPart('popup', sheet ? height : (ref ?? ghost))
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay sheet={sheet} />
      <AlertDialogPrimitive.Popup
        data-slot="alert-dialog-content"
        ref={popup}
        data-size={size}
        className={cn(
          'group/alert-dialog-content group/depth @container/dialog fixed z-50 flex flex-col [&>*]:min-w-0 [&>*]:shrink-0 -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-xl bg-popover p-4 text-popover-foreground shadow-2xl ring-1 ring-foreground/10 duration-base ease-enter data-closed:duration-fast data-closed:ease-out outline-none data-nested-dialog-open:brightness-75 data-[size=default]:max-w-xs data-[size=sm]:max-w-xs data-[size=default]:sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 data-closed:zoom-out-95',
          sheet && 'max-sm:pb-rise max-sm:data-[size=default]:max-w-none max-sm:rounded-b-none',
          className,
        )}
        data-sheet={sheet ? '' : undefined}
        {...props}
        data-layer="dialog"
        onKeyDown={(e) => {
          onKeyDown?.(e)
          trapTab(e)
        }}
      />
    </AlertDialogPortal>
  )
}

function AlertDialogHeader({ className, ref, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-header"
      ref={useHeadRoom(ref)}
      className={cn(
        // At the left on every window, as in every other dialog: its answers stand at the right.
        'grid grid-rows-[auto_1fr] place-items-start gap-1.5 text-left has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]',
        headGround,
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        // A question has nothing but its answers to press: they are larger than elsewhere, and the foot is no higher for it.
        'dialog-foot -mx-4 -mb-4 rounded-b-xl border-t bg-muted/50 px-(--foot-side) py-2.5 phone:py-2 max-sm:group-data-[sheet]/alert-dialog-content:pt-3 max-sm:group-data-[sheet]/alert-dialog-content:pb-(--foot-under) [&_button[data-variant]]:min-h-9 [&_button[data-variant]]:min-w-22 [&_button[data-variant]]:px-3.5 phone:[&_button[data-variant]]:min-h-10 phone:[&_button[data-variant]]:min-w-24 phone:[&_button[data-variant]]:text-[0.9375rem]',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogMedia({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn(
        "mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:group-data-[size=default]/alert-dialog-content:row-span-2 *:[svg:not([class*='size-'])]:size-6",
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(
        'font-heading text-base font-medium sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={cn(
        'text-sm text-pretty text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogAction({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button data-slot="alert-dialog-action" className={cn(className)} {...props} />
}

function AlertDialogCancel({
  className,
  variant = 'outline',
  size = 'default',
  ...props
}: AlertDialogPrimitive.Close.Props & Pick<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      className={cn(className)}
      render={<Button variant={variant} size={size} />}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
