import { FileCode2, FileText, Printer, type LucideIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { t } from '@/i18n'

// Taking a page out of PetalBook: one dialog with the ways to do it, a dialog and not a submenu so that it works the
// same on a phone and with a finger. Markdown and HTML are named and not yet there (a file is made by the server, and
// that comes next); the print view is how a page becomes a PDF, with no route of the server (docs/api.md, "Printing
// and PDF").
export function ExportDialog({ onPrint, onClose }: { onPrint: () => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-slot="export-dialog">
        <DialogHeader>
          <DialogTitle>{t.exporting.title}</DialogTitle>
          <DialogDescription>{t.exporting.description}</DialogDescription>
        </DialogHeader>
        <ul aria-label={t.exporting.choices} className="flex flex-col gap-2">
          <Choice icon={FileText} label={t.exporting.markdown} hint={t.exporting.markdownHint} soon />
          <Choice icon={FileCode2} label={t.exporting.html} hint={t.exporting.htmlHint} soon />
          <Choice
            icon={Printer}
            label={t.exporting.print}
            hint={t.exporting.printHint}
            onChoose={() => {
              onClose()
              onPrint()
            }}
          />
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function Choice({
  icon: Icon,
  label,
  hint,
  soon,
  onChoose,
}: {
  icon: LucideIcon
  label: string
  hint: string
  soon?: boolean
  onChoose?: () => void
}) {
  return (
    <li>
      <button
        type="button"
        disabled={soon}
        onClick={onChoose}
        data-choice={label}
        className="flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left outline-none transition-colors enabled:hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 touch-hit-y"
      >
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">{label}</span>
          <span className="text-xs text-muted-foreground">{soon ? `${hint} · ${t.exporting.soon}` : hint}</span>
        </span>
      </button>
    </li>
  )
}
