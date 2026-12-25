import { Disclosure } from '@/components/ui/disclosure'
import { tp } from '@/i18n/props'

// The fields the system keeps (the page's id and the day it was made): shown, never edited. Collapsed, so they stay out
// of the way.
export function SystemFields({ id, created }: { id: string; created?: string }) {
  return (
    <Disclosure
      className="text-xs text-muted-foreground"
      data-slot="system-fields"
      label={tp.panel.system}
      buttonClassName="min-h-8"
    >
      <dl className="mt-1 grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-3 gap-y-1" title={tp.panel.systemHelp}>
        <dt>{tp.panel.systemId}</dt>
        <dd className="font-mono text-foreground/80 select-all" data-field="id">
          {id}
        </dd>
        {created && (
          <>
            <dt>{tp.panel.systemCreated}</dt>
            <dd className="font-mono text-foreground/80" data-field="created">
              {created}
            </dd>
          </>
        )}
      </dl>
    </Disclosure>
  )
}
