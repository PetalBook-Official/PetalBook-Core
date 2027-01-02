import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu'
import { cn } from 'cn'
import { useEdgeRoom } from './floatingGap'
import { useLayerPart } from '@/lib/backing'
import { useLayerRoot } from '@/lib/layers'
import { pressing } from '@/lib/pickUp'
import { useSheetHeight } from '@/components/ui/sheetHeight'

function ContextMenu({ ...props }: ContextMenuPrimitive.Root.Props) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...useLayerRoot(props)} />
}

// (On what can be picked up a long press does that first, and the menu comes when the finger is let go there: lib/pickUp.)
function ContextMenuTrigger({ onTouchStart, ...props }: ContextMenuPrimitive.Trigger.Props) {
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      onTouchStart={(e) => {
        onTouchStart?.(e)
        if (pressing()) e.preventBaseUIHandler()
      }}
      {...props}
    />
  )
}

// (Asked for the edges only while it is open. What is closed is drawn anew too as a keyboard comes, and the answer costs a
// layout of the page.)
function Positioner(props: ContextMenuPrimitive.Positioner.Props) {
  return <ContextMenuPrimitive.Positioner collisionPadding={useEdgeRoom()} {...props} />
}

function ContextMenuContent({ className, ref, ...props }: ContextMenuPrimitive.Popup.Props) {
  // (On a phone it begins to move once it is drawn, as the other menus do.)
  const popup = useLayerPart('popup', useSheetHeight(ref))
  return (
    <ContextMenuPrimitive.Portal>
      <Positioner className="isolate z-50 outline-none">
        <ContextMenuPrimitive.Popup
          data-slot="context-menu-content"
          ref={popup}
          className={cn(
            'z-50 max-h-(--available-height) min-w-40 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-fast ease-enter data-closed:ease-out outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95',
            className,
          )}
          {...props}
        />
      </Positioner>
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuItem({
  className,
  variant = 'default',
  ...props
}: ContextMenuPrimitive.Item.Props & {
  variant?: 'default' | 'destructive'
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-variant={variant}
      className={cn(
        "group/context-menu-item relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm pointer-coarse:min-h-11 outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive",
        className,
      )}
      {...props}
    />
  )
}

function ContextMenuSeparator({ className, ...props }: ContextMenuPrimitive.Separator.Props) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  )
}

export { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator }
