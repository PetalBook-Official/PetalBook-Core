import { useId, type ComponentProps, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { cn } from 'cn'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { ResponsiveDialog } from './ResponsiveDialog'

// The one button a list is added to with, at the end of its heading's line: a FormDialog does the rest. When nothing
// more can be added it stays in the tab order, so that focus has somewhere to come back to.
export function AddButton({ children, className, onClick, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="outline"
      focusableWhenDisabled
      className={cn('shrink-0 data-disabled:cursor-default data-disabled:opacity-50', className)}
      onClick={(e) => {
        // Not every browser focuses a button that is clicked, and the dialog gives focus back to what had it.
        e.currentTarget.focus({ preventScroll: true })
        onClick?.(e)
      }}
      {...props}
    >
      <Plus aria-hidden="true" />
      {children}
    </Button>
  )
}

// A dialog (a sheet on a phone) with one form. While the request is out it cannot be closed, by a click outside or
// anything else: what it answers has a place to be said, with what was typed still there.
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  cancel,
  submit,
  busy,
  disabled,
  onSubmit,
  error,
  slot,
  finalFocus,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  cancel: string
  submit: string
  busy: boolean
  // What is typed cannot be sent yet.
  disabled?: boolean
  onSubmit: () => void
  error: string
  slot: string
  // Where focus goes when it closes; without it, to what had it.
  finalFocus?: ComponentProps<typeof ResponsiveDialog>['finalFocus']
  children: ReactNode
}) {
  const id = useId()
  return (
    <ResponsiveDialog
      open={open}
      busy={busy}
      finalFocus={finalFocus}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
      title={title}
      description={description}
      footer={
        <>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            {cancel}
          </Button>
          <Button type="submit" form={id} busy={busy} disabled={disabled}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className="flex flex-col gap-3 py-1"
        data-slot={slot}
        onSubmit={(e) => {
          e.preventDefault()
          // A dialog over a form is inside it for React, though not in the page.
          e.stopPropagation()
          if (!busy && !disabled) onSubmit()
        }}
      >
        {children}
        <FormNotice>{error}</FormNotice>
      </form>
    </ResponsiveDialog>
  )
}
