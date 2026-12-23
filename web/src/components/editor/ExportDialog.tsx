import { FileCode2, FileText, Printer } from 'lucide-react'
import { useCanExport } from '@/api/hooks'
import { Choice, ExportChoices, type ExportOption } from '@/components/export/ExportChoices'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { t } from '@/i18n'
import { printsHere } from '@/lib/shell'

// Taking a page out of PetalBook: one dialog with the ways to do it, a dialog and not a submenu so that it works the
// same on a phone and with a finger. Markdown and HTML are files the server makes and streams (docs/api.md, "Exports and
// downloads"); they are left out while the organization does not let the person export. The print view is how a page
// becomes a PDF, with no route of the server (docs/api.md, "Printing and PDF"); it is left out in a phone's app that
// does not print.
export function ExportDialog({ page, onPrint, onClose }: { page: string; onPrint: () => void; onClose: () => void }) {
  const canExport = useCanExport()
  const options: ExportOption[] = canExport
    ? [
        { format: 'md', icon: FileText, label: t.exporting.markdown, hint: t.exporting.markdownHint },
        { format: 'html', icon: FileCode2, label: t.exporting.html, hint: t.exporting.htmlHint },
      ]
    : []
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-slot="export-dialog">
        <DialogHeader>
          <DialogTitle>{t.exporting.title}</DialogTitle>
          <DialogDescription>{t.exporting.description}</DialogDescription>
        </DialogHeader>
        <ExportChoices scope={{ page }} options={options} label={t.exporting.choices}>
          {printsHere() && (
            <Choice
              icon={Printer}
              label={t.exporting.print}
              hint={t.exporting.printHint}
              onChoose={() => {
                onClose()
                onPrint()
              }}
            />
          )}
        </ExportChoices>
      </DialogContent>
    </Dialog>
  )
}
