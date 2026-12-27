import { useState } from 'react'
import { Download } from 'lucide-react'
import { useCanExport } from '@/api/hooks'
import ExportFolderDialog from '@/components/files/ExportFolderDialog'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { inDevicePlace } from '@/lib/shell'
import { SettingsSection } from './SettingsParts'

// The whole space, as a zip of Markdown or an HTML site (shown to whoever may export from it). Behind one button and a
// dialog: looking at the page asks the server for nothing.
export function ExportSection() {
  const canExport = useCanExport()
  const [open, setOpen] = useState(false)
  if (!canExport) return null
  return (
    <SettingsSection title={t.exporting.spaceTitle} id="space-export-title">
      <p className="text-sm text-muted-foreground">{t.exporting.spaceHelp}</p>
      {inDevicePlace() && <p className="text-sm text-muted-foreground">{t.places.deletedWithApp}</p>}
      <div>
        <Button type="button" variant="outline" onClick={() => setOpen(true)} data-export-space>
          <Download aria-hidden="true" />
          {t.exporting.spaceOpen}
        </Button>
      </div>
      {open && <ExportFolderDialog path="" onClose={() => setOpen(false)} />}
    </SettingsSection>
  )
}
