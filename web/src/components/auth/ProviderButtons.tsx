import { providerStartUrl } from '@/api/client'
import type { PublicProvider } from '@/api/types'
import { cn } from 'cn'
import { buttonVariants } from '@/components/ui/button'
import { Button } from '@/components/ui/button'
import { ts } from '@/i18n/signin'
import { ProviderIcon, presetOf } from './ProviderIcon'

// 44px high: a touch target on a phone or tablet, and the least the brands' guidelines ask for.
export const WIDE = 'w-full min-w-0 justify-center gap-2.5 px-3 h-11'

// Google, Microsoft and Apple ask for their button in set colours, light and dark: Google's white (dark grey in the
// dark) with its grey border, Microsoft's white (dark grey) with the grey text, Apple's black (white in the dark).
const BRAND_BUTTON = {
  google:
    'border-[#747775] bg-white text-[#1f1f1f] hover:bg-[#f2f2f2] hover:text-[#1f1f1f] dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f20] dark:hover:text-[#e3e3e3]',
  microsoft:
    'border-[#8c8c8c] bg-white text-[#5e5e5e] hover:bg-[#f2f2f2] hover:text-[#5e5e5e] dark:border-transparent dark:bg-[#2f2f2f] dark:text-white dark:hover:bg-[#3a3a3a] dark:hover:text-white',
  apple:
    'border-black bg-black text-white hover:bg-[#222] hover:text-white dark:border-white dark:bg-white dark:text-black dark:hover:bg-[#e6e6e6] dark:hover:text-black',
} as const
type Branded = keyof typeof BRAND_BUTTON
const brandOf = (icon: string): Branded | '' => {
  const p = presetOf(icon)
  return p === 'google' || p === 'microsoft' || p === 'apple' ? p : ''
}

// The classes of a provider's button: the app's own style, and the brand's colours for Google, Microsoft and Apple.
export function providerButtonClass(icon: string, variant: 'outline' | 'default' = 'outline'): string {
  const b = brandOf(icon)
  return cn(buttonVariants({ variant }), WIDE, b !== '' && BRAND_BUTTON[b])
}

// The brand's wording ("Sign in with Google") for a provider that is that brand; a provider the administrators
// named otherwise ("Company SSO", with the Microsoft mark) says its own name.
export function signInText(p: { name: string; icon: string }): string {
  const b = brandOf(p.icon)
  return b !== '' && p.name.trim().toLowerCase() === b ? ts.login.withBrand[b] : ts.login.withProvider(p.name)
}

// The sign-in page's buttons: each is a plain navigation to the provider's `start` (docs/api.md,
// "Starting"), so they work without scripts and another site cannot start one for the person.
export function ProviderLinks({
  providers,
  ret,
  onPick,
}: {
  providers: PublicProvider[]
  ret: string
  // Called as the browser leaves for the provider (it is a navigation, so this only notes it).
  onPick?: (p: PublicProvider) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-2">
      {providers.map((p) => (
        <a
          key={`${p.kind}/${p.slug}`}
          href={providerStartUrl(p.kind, p.slug, ret)}
          onClick={() => onPick?.(p)}
          className={providerButtonClass(p.icon)}
        >
          <ProviderIcon icon={p.icon} colour />
          <span className="min-w-0 truncate">{signInText(p)}</span>
        </a>
      ))}
    </div>
  )
}

// The same buttons where a token or a session has to be sent (setup, invite, link): they ask for the address first.
export function ProviderActions({
  providers,
  label,
  onPick,
  disabled,
}: {
  providers: PublicProvider[]
  label: (name: string) => string
  onPick: (p: PublicProvider) => void
  disabled?: boolean
}) {
  return (
    <div className="grid grid-cols-1 gap-2">
      {providers.map((p) => (
        <Button
          key={`${p.kind}/${p.slug}`}
          type="button"
          variant="outline"
          className={providerButtonClass(p.icon)}
          disabled={disabled}
          onClick={() => onPick(p)}
        >
          <ProviderIcon icon={p.icon} colour />
          <span className="min-w-0 truncate">{label(p.name)}</span>
        </Button>
      ))}
    </div>
  )
}
