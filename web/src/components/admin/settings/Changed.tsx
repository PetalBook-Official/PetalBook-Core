import type { ReactNode } from 'react'
import { PencilLine } from 'lucide-react'
import { tt } from '@/i18n/tenants'

// A field of a form that joins the page's draft (useDraftBlock) is marked while it differs from the server: a bar at its
// edge and the word "Changed", so the mark is not colour alone. Rows of settings do the same in their own way.
export function Changed({ on, children, className = '' }: { on: boolean; children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative min-w-0 ${on ? "before:absolute before:inset-y-0 before:-left-3 before:w-1 before:rounded-full before:bg-primary before:content-['']" : ''} ${className}`}
      data-changed={on ? '' : undefined}
    >
      {children}
      {on && <ChangedMark />}
    </div>
  )
}

export function ChangedMark() {
  return (
    <span data-slot="changed-mark" className="mt-1 inline-flex items-center gap-1 text-xs font-medium">
      <PencilLine className="size-3.5" aria-hidden="true" />
      {tt.settings.changed}
    </span>
  )
}
