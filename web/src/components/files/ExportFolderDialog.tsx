import { FileText, Globe } from 'lucide-react'
import { ExportChoices, type ExportOption } from '@/components/export/ExportChoices'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { baseName } from '@/lib/folders'
import { t } from '@/i18n'

export const folderExportOptions = (): ExportOption[] => [
  { format: 'md', icon: FileText, label: t.exporting.folderMarkdown, hint: t.exporting.folderMarkdownHint },
  { format: 'site', icon: Globe, label: t.exporting.folderSite, hint: t.exporting.folderSiteHint },
]

// Exports a folder, and everything below it, as a zip of Markdown or an HTML site. Loaded when it is first opened.
export default function ExportFolderDialog({ path, onClose }: { path: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-slot="export-folder-dialog">
        <DialogHeader>
          <DialogTitle>{t.exporting.folderTitle(baseName(path))}</DialogTitle>
          <DialogDescription>{t.exporting.folderDescription}</DialogDescription>
        </DialogHeader>
        <ExportChoices scope={{ folder: path }} options={folderExportOptions()} label={t.exporting.choices} />
      </DialogContent>
    </Dialog>
  )
}
