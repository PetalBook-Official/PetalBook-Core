import { useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from 'cn'
import type { Asks } from '@/lib/layers'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SegmentedIndicator } from '@/components/ui/segmented'

// A dialog on a computer, a sheet that rises from the bottom on a phone. The body scrolls inside it; the
// actions (`footer`) stay in view under it. Footer buttons carry words only: icons are for actions on a page.
// It is one dialog whose looks follow the window, so what is typed in it stays when a phone is turned or folded.
export function ResponsiveDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  asks,
  finalFocus,
  busy,
}: {
  // Closing it may ask first (ui/dialog).
  asks?: Asks['asks']
  // Closing it is refused now (ui/dialog).
  busy?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  // Where focus goes when it closes; without it, to what had it.
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus']
}) {
  return (
    <Dialog open={open} asks={asks} busy={busy} onOpenChange={onOpenChange}>
      <DialogContent scroll className="sm:max-w-xl" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogBody className="block sm:max-h-[min(60vh,32rem)]">{children}</DialogBody>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}

// A dialog that remembers whether it is open, for a page that has one button to open it.
export function useDialogState(initial = false) {
  const [open, setOpen] = useState(initial)
  return { open, setOpen }
}

// The tab strip of a dialog with a few tabs.
// With an `idPrefix` each tab gets an id and names the panel it controls (`dialogPanelId`), which the dialog gives the
// same prefix and `role="tabpanel"`.
export const dialogTabId = (prefix: string, id: string) => `${prefix}-tab-${id}`
export const dialogPanelId = (prefix: string, id: string) => `${prefix}-panel-${id}`

export function DialogTabs<T extends string>({
  tabs,
  value,
  onChange,
  idPrefix,
}: {
  tabs: { id: T; label: string }[]
  value: T
  onChange: (id: T) => void
  idPrefix?: string
}) {
  return (
    <div role="tablist" className="relative flex gap-0.5 rounded-full bg-muted p-0.5">
      <SegmentedIndicator at={tabs.findIndex((tab) => tab.id === value)} count={tabs.length} />
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={idPrefix === undefined ? undefined : dialogTabId(idPrefix, tab.id)}
          aria-controls={idPrefix === undefined ? undefined : dialogPanelId(idPrefix, tab.id)}
          aria-selected={tab.id === value}
          className={cn(
            'relative min-h-10 min-w-0 flex-1 rounded-full px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            tab.id === value ? '' : 'text-muted-foreground hover:text-foreground',
          )}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
