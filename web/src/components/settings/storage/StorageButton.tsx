import type { ComponentProps } from 'react'
import { useOpenSettings } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'

// The way to Settings, Storage from a message that says the device is full. (The page is an app's: offer it only there.)
export function StorageButton({ onClick, ...props }: ComponentProps<typeof Button>) {
  const openSettings = useOpenSettings()
  return (
    <Button
      {...props}
      onClick={(e) => {
        onClick?.(e)
        openSettings('storage')
      }}
    >
      {t.settingsUi.sections.storage}
    </Button>
  )
}
