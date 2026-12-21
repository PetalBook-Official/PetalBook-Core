import { useCanExport } from '@/api/hooks'
import { ExportChoices } from '@/components/export/ExportChoices'
import { folderExportOptions } from '@/components/files/ExportFolderDialog'
import { t } from '@/i18n'
import { SettingsSection } from './SettingsParts'

// The whole space, as a zip of Markdown or an HTML site (shown to whoever may export from it).
export function ExportSection() {
  const canExport = useCanExport()
  if (!canExport) return null
  return (
    <SettingsSection title={t.exporting.spaceTitle} id="space-export-title" description={t.exporting.spaceHelp}>
      <ExportChoices scope={{ folder: '' }} options={folderExportOptions()} label={t.exporting.choices} />
    </SettingsSection>
  )
}
