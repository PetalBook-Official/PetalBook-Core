import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme, type Theme } from '@/providers/theme'
import { t } from '@/i18n'

const MODES: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: t.theme.light, Icon: Sun },
  { value: 'dark', label: t.theme.dark, Icon: Moon },
  { value: 'system', label: t.theme.system, Icon: Monitor },
]

// A row of buttons of which exactly one is chosen (light, dark, system).
export function ModeControl() {
  const { theme, setTheme } = useTheme()
  return (
    <div
      role="radiogroup"
      aria-label={t.prefs.mode}
      className="inline-flex max-w-full flex-wrap rounded-lg border p-0.5"
    >
      {MODES.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          onClick={() => setTheme(value)}
          className={`touch-hit-y inline-flex h-7 pointer-coarse:h-9 items-center gap-1.5 rounded-md px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${theme === value ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <Icon className="size-3.5" />
          {label}
        </button>
      ))}
    </div>
  )
}
