import type { ReactNode } from 'react'
import { PencilLine } from 'lucide-react'
import { tt } from '@/i18n/tenants'
import { cn } from 'cn'
import { FormNotice } from '@/components/auth/Field'
import { Reveal } from '@/components/ui/motion'
import { useBlockMessage } from './draft'

// A field of a form that joins the page's draft (useDraftBlock) is marked while it differs from the server: a bar at its
// edge and the word "Changed", so the mark is not color alone. Rows of settings do the same in their own way.
export function Changed({ on, children, className = '' }: { on: boolean; children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative min-w-0 ${on ? "before:absolute before:inset-y-0 before:-left-3 before:w-1 before:rounded-full before:bg-primary before:content-['']" : ''} ${className}`}
      data-changed={on ? '' : undefined}
    >
      {children}
      <Reveal open={on}>{on && <ChangedMark className="mt-1" />}</Reveal>
    </div>
  )
}

// On a title's line it takes no room of its own, so the control beside the title stays where it is.
export function ChangedMark({ className }: { className?: string }) {
  return (
    <span data-slot="changed-mark" className={cn('inline-flex items-center gap-1 text-xs font-medium', className)}>
      <PencilLine className="size-3.5" aria-hidden="true" />
      {tt.settings.changed}
    </span>
  )
}

// A part of a form that joins the page's draft, under the id its changes and its refusal are kept by: the page's Save
// brings the first one the server refused into view and focuses it.
export function BlockPart({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div data-setting-id={id} tabIndex={-1} className="scroll-mt-24 outline-none">
      {children}
    </div>
  )
}

// What the server (or the form's own check) refused, under the part it is about; kept by the page's draft, so that it
// outlives a form drawn again.
export function BlockError({ id }: { id: string }) {
  const [message] = useBlockMessage(id)
  return <FormNotice>{message?.text}</FormNotice>
}
