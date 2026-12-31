import { KeyRound, LogIn } from 'lucide-react'
import { BrandIcon, isBrand, type Brand } from '@/components/brand/BrandIcon'

// The icons an administrator can choose for a provider: `preset:<name>`. They are drawn here, never loaded
// from an address, so the sign-in page asks no other site for anything. Each is a simple mark in the
// provider's color, not its logo. The brands Simple Icons carries (and Microsoft's own mark) are drawn as
// their brand icons (BrandIcon).
export const ICON_PRESETS = [
  'google',
  'microsoft',
  'apple',
  'github',
  'gitlab',
  'gitea',
  'forgejo',
  'codeberg',
  'okta',
  'keycloak',
  'authentik',
  'key',
] as const
export type IconPreset = (typeof ICON_PRESETS)[number]

const MARKS: Record<Exclude<IconPreset, 'key' | Brand>, { letter: string; color: string }> = {
  okta: { letter: 'O', color: '#007dc1' },
  keycloak: { letter: 'K', color: '#4d4d4d' },
  authentik: { letter: 'A', color: '#fd4b2d' },
}

export const presetOf = (icon: string): IconPreset | '' => {
  const name = icon.startsWith('preset:') ? icon.slice(7) : ''
  return (ICON_PRESETS as readonly string[]).includes(name) ? (name as IconPreset) : ''
}

// The marks of Google and Microsoft are in their own colors.
export function ProviderIcon({
  icon,
  className = 'size-4',
  plain = false,
}: {
  icon: string
  className?: string
  // In the color of the words: on a filled button, where their colors cannot be seen.
  plain?: boolean
}) {
  const preset = presetOf(icon)
  if (isBrand(preset)) return <BrandIcon type={preset} className={className} color={!plain} />
  if (preset === 'key') return <KeyRound aria-hidden="true" className={className} />
  if (!preset) return <LogIn aria-hidden="true" className={className} />
  const mark = MARKS[preset as keyof typeof MARKS]
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={className} data-icon={preset}>
      <rect width="16" height="16" rx="4" fill={mark.color} />
      <text
        x="8"
        y="11.2"
        textAnchor="middle"
        fontSize={mark.letter.length > 1 ? 7 : 9}
        fontWeight="700"
        fill="#fff"
        fontFamily="system-ui, sans-serif"
      >
        {mark.letter}
      </text>
    </svg>
  )
}
