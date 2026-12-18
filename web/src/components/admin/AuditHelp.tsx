import type { AuditCategoryInfo } from '@/api/types'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { tsec } from '@/i18n/security'
import { categoryLabel } from './auditView'

const ta = tsec.audit

// What the log records: the page's explanation, and the categories that are switched off (nothing is written to them)
// with the setting that switches each on. It is in the "..." menu of the toolbar, so the list takes no room on the page.
export function AuditHelpDialog({
  categories,
  downloadOn,
  onClose,
}: {
  categories: AuditCategoryInfo[] | undefined
  downloadOn: boolean
  onClose: () => void
}) {
  const off = (categories ?? []).filter((c) => !c.on)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-slot="audit-help" sheet>
        <DialogHeader>
          <DialogTitle>{ta.helpLabel}</DialogTitle>
          <DialogDescription>{ta.help}</DialogDescription>
        </DialogHeader>
        <section className="grid gap-2" aria-labelledby="audit-help-unrecorded">
          <h3 id="audit-help-unrecorded" className="text-sm font-medium">
            {ta.unrecordedTitle}
          </h3>
          {categories === undefined ? (
            <Skeleton className="h-4 w-48" aria-busy="true" />
          ) : off.length === 0 ? (
            <p className="text-sm text-muted-foreground">{ta.unrecordedNone}</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{ta.unrecordedLead}</p>
              <ul data-slot="audit-unrecorded" className="grid gap-2 text-sm">
                {off.map((c) => (
                  <li key={c.id} data-category={c.id} className="grid gap-0.5">
                    <span className="font-medium">{categoryLabel(c.id)}</span>
                    {c.setting && <span className="text-muted-foreground">{ta.categoryOffHint(c.setting)}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        {downloadOn && (
          <p className="text-xs text-muted-foreground" data-slot="audit-download-note">
            {ta.downloadNote}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
