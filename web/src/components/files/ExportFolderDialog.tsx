import { FileText, Globe } from 'lucide-react'
import { useActiveSpace } from '@/api/hooks'
import { ExportChoices, type ExportOption } from '@/components/export/ExportChoices'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { baseName } from '@/lib/folders'
import { t } from '@/i18n'

export const folderExportOptions = (): ExportOption[] => [
  { format: 'md', icon: FileText, label: t.exporting.folderMarkdown, hint: t.exporting.folderMarkdownHint },
  { format: 'site', icon: Globe, label: t.exporting.folderSite, hint: t.exporting.folderSiteHint },
]

// Exports a folder, and everything below it, or (with the path '') the whole space, as a zip of Markdown or an HTML
// site. Nothing is asked of the server until a format is picked. Loaded when it is first opened.
export default function ExportFolderDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent data-slot="export-folder-dialog">
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug [overflow-wrap:anywhere]">
            {path === '' ? t.exporting.spaceDialogTitle(space?.name ?? '') : t.exporting.folderTitle(baseName(path))}
          </DialogTitle>
          <DialogDescription>
            {path === '' ? t.exporting.formatPrompt : t.exporting.folderDescription}
          </DialogDescription>
        </DialogHeader>
        <ExportChoices
          scope={{ folder: path }}
          options={folderExportOptions()}
          label={t.exporting.choices}
          onLeave={onClose}
        />
      </DialogContent>
    </Dialog>
  )
}
