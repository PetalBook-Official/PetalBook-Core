import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cn } from 'cn'

import { Button } from '@/components/ui/button'
import { XIcon } from 'lucide-react'
import { t } from '@/i18n'
import { useExitGhost } from '@/components/ui/exitGhost'
import { trapTab } from '@/components/ui/focusTrap'
import { scrollFadeDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { useSheetHeight } from '@/components/ui/sheetHeight'
import { CornerRoom, headGround, useHeadRoom } from '@/components/ui/layerHead'
import { useLayerEdges } from '@/lib/windowEdges'
import { give, useLayerPart } from '@/lib/backing'
import { useLayerRoot, type Asks } from '@/lib/layers'

function Dialog({ ...props }: DialogPrimitive.Root.Props & Asks) {
  return <DialogPrimitive.Root data-slot="dialog" {...useLayerRoot(props)} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

// `page`: on a phone what it lies under takes the whole screen as a page does (the settings, the search), so a bar at
// the side of the screen stays (layout/BottomBar).
// `sheet`: on a phone what lies on it is a sheet, and it fades along with that.
function DialogOverlay({
  className,
  page,
  sheet,
  ...props
}: DialogPrimitive.Backdrop.Props & { page?: boolean; sheet?: boolean }) {
  useLayerEdges()
  const scrim = useLayerPart('scrim', useExitGhost())
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      data-page={page ? '' : undefined}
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

function DialogContent({
  className,
  children,
  showCloseButton = true,
  sheet = false,
  scroll = false,
  full = false,
  onKeyDown,
  ref,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  // A form too tall for a small screen: it scrolls inside the screen, and on a phone it is a sheet that rises from the
  // bottom edge (clear of the home indicator) instead of a box in the middle.
  sheet?: boolean
  // A long dialog whose header and footer stay in view while only the `DialogBody` between them scrolls. It takes
  // the phone placement of a sheet too, so the footer sits at the bottom edge.
  scroll?: boolean
  // The whole window on a phone.
  full?: boolean
}) {
  const ghost = useExitGhost()
  const popup = useLayerPart('popup', useSheetHeight(ref ?? ghost))
  const rises = sheet || scroll
  return (
    <DialogPortal>
      <DialogOverlay sheet={rises} />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        ref={popup}
        className={cn(
          // (A column, not a grid: in a grid the head could not stick. What it holds keeps its height, and it scrolls.)
          'group/depth @container/dialog fixed z-50 flex flex-col [&>*]:min-w-0 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-2xl ring-1 ring-foreground/10 duration-base ease-enter data-closed:duration-fast data-closed:ease-out outline-none data-nested-dialog-open:brightness-75 sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 data-closed:zoom-out-95',
          rises && 'max-sm:pb-rise max-sm:max-w-none max-sm:rounded-b-none',
          full && 'max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none',
          scroll ? 'overflow-hidden overflow-y-hidden' : !full && '[&>*]:shrink-0',
          className,
        )}
        data-sheet={rises ? '' : undefined}
        data-full={full ? '' : undefined}
        {...props}
        // What it is, whatever `data-slot` the caller gives it: where it stands and what it keeps clear of (edges.css).
        data-layer="dialog"
        onKeyDown={(e) => {
          onKeyDown?.(e)
          trapTab(e)
        }}
      >
        {children}
        {showCloseButton && (
          <CornerRoom>
            <DialogPrimitive.Close
              data-slot="dialog-close"
              render={<Button variant="ghost" className="absolute top-2 right-(--press-side)" size="icon-sm" />}
            >
              <XIcon />
              <span className="sr-only">{t.common.close}</span>
            </DialogPrimitive.Close>
          </CornerRoom>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ref, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      ref={useHeadRoom(ref)}
      className={cn('flex shrink-0 flex-col gap-2', headGround, className)}
      {...props}
    />
  )
}

// The part of a `scroll` dialog that scrolls: the header above it and the footer below it stay where they are. Where
// there is more below, it fades above the footer (scroll-fade); under the header, the header's own ground does it.
function DialogBody({ className, ref, ...props }: React.ComponentProps<'div'>) {
  const body = React.useRef<HTMLDivElement>(null)
  useScrollFadeDown(body)
  return (
    <div
      data-slot="dialog-body"
      ref={(el) => {
        body.current = el
        give(ref, el)
      }}
      className={cn(
        '-mx-4 grid min-h-0 flex-1 content-start gap-4 overscroll-contain px-4',
        scrollFadeDownClass,
        className,
      )}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'dialog-foot -mx-4 -mb-4 shrink-0 rounded-b-xl border-t bg-muted/50 px-(--foot-side) pt-4 pb-(--foot-under) phone:pt-3',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && <DialogPrimitive.Close render={<Button variant="outline" />}>Close</DialogPrimitive.Close>}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('font-heading text-base leading-none font-medium', className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        'text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
