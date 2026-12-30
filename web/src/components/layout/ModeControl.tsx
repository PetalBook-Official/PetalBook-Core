import { Monitor, Moon, Sun } from 'lucide-react'
import { Segmented } from '@/components/ui/segmented'
import { useTheme, type Theme } from '@/providers/theme'
import { t } from '@/i18n'

const MODES: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: t.theme.light, Icon: Sun },
  { value: 'dark', label: t.theme.dark, Icon: Moon },
  { value: 'system', label: t.theme.system, Icon: Monitor },
]

// Light, dark or as the system has it.
export function ModeControl() {
  const { theme, setTheme } = useTheme()
  return (
    <Segmented
      label={t.prefs.mode}
      value={theme}
      options={MODES.map(({ value, label, Icon }) => ({
        value,
        label,
        icon: <Icon aria-hidden="true" className="size-3.5 shrink-0" />,
      }))}
      onChange={(v) => setTheme(v as Theme)}
    />
  )
}
