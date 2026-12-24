import { useState, type MouseEvent, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { providerStartUrl } from '@/api/client'
import type { PublicProvider } from '@/api/types'
import { cn } from 'cn'
import { buttonVariants } from '@/components/ui/button'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { ts } from '@/i18n/signin'
import { ProviderIcon, presetOf } from './ProviderIcon'

// 44px high: a touch target on a phone or tablet, and the least the brands' guidelines ask for.
export const WIDE = 'w-full min-w-0 justify-center gap-2.5 px-3 min-h-11 pointer-coarse:min-h-11 touch-hit'

// Google, Microsoft and Apple ask for their button in set colors, light and dark: Google's white (dark gray in the
// dark) with its gray border, Microsoft's white (dark gray) with the gray text, Apple's white with an outline (its style
// for a light page that stands out least) and plain white in the dark.
const BRAND_BUTTON = {
  google:
    'border-[#747775] bg-white text-[#1f1f1f] hover:bg-[#f2f2f2] hover:text-[#1f1f1f] dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f20] dark:hover:text-[#e3e3e3]',
  microsoft:
    'border-[#8c8c8c] bg-white text-[#5e5e5e] hover:bg-[#f2f2f2] hover:text-[#5e5e5e] dark:border-transparent dark:bg-[#2f2f2f] dark:text-white dark:hover:bg-[#3a3a3a] dark:hover:text-white',
  apple:
    'border-border bg-white text-black hover:bg-neutral-100 hover:text-black dark:border-white dark:bg-white dark:text-black dark:hover:bg-neutral-200 dark:hover:text-black',
} as const
type Branded = keyof typeof BRAND_BUTTON
const brandOf = (icon: string): Branded | '' => {
  const p = presetOf(icon)
  return p === 'google' || p === 'microsoft' || p === 'apple' ? p : ''
}

// The classes of a provider's button: the app's own style, and the brand's colors for Google, Microsoft and Apple.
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

// One way in of the sign-in page's list: the mark at the start, then what it does in full ("Sign in with Google"),
// full width and 44px high, the same for every way in.
export const TILE =
  'relative flex min-h-11 w-full min-w-0 items-center justify-center gap-2 rounded-lg border border-border bg-background px-11 py-2 @max-[17rem]/tiles:pr-3 text-sm font-medium text-foreground outline-none pb-press hover:bg-muted active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_8%)] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:border-input dark:bg-input/30 dark:hover:bg-input/50 dark:active:bg-input/70'

// The words of a row, on one line. In large text on a phone they take more lines: cut, every row would say "Sign…".
export const TILE_TEXT =
  'min-w-0 truncate @max-[17rem]/tiles:text-center @max-[17rem]/tiles:[overflow-wrap:anywhere] @max-[17rem]/tiles:whitespace-normal'

// Where the mark sits in a row of the list: at the start, so the words of every row line up in the middle.
export const TILE_MARK = 'absolute left-3.5 top-1/2 size-5 -translate-y-1/2'

// The one main button of the step an organization's single sign-on has: the app's own colors, whatever the provider.
// The name of the organization may be long: it wraps, so that the button always ends in what it does.
export const SSO_BUTTON = cn(buttonVariants({ variant: 'default' }), WIDE, 'py-2 whitespace-normal')

// A choice of a step that is not its main one: plain words, 44px high for a finger.
export const QUIET =
  'inline-flex min-h-11 items-center justify-center text-sm text-muted-foreground pb-press hover:text-foreground active:opacity-60'

// In place of the mark while the row's request or navigation is on its way.
export function TileSpinner() {
  return (
    <span aria-hidden="true" className={TILE_MARK}>
      <Loader2 className="size-5 animate-spin" />
    </span>
  )
}

// The ways in, one under another.
export function TileGrid({ children }: { children: ReactNode }) {
  return (
    <div data-slot="tiles" className="@container/tiles grid grid-cols-1 gap-2">
      {children}
    </div>
  )
}

// The sign-in page's rows, one for each provider: each is a plain navigation to the provider's `start` (docs/api.md,
// "Starting"), so they work without scripts and another site cannot start one for the person. Each says the brand's
// wording ("Sign in with Google").
export function ProviderLinks({
  providers,
  ret,
  onPick,
  pressed,
}: {
  providers: PublicProvider[]
  ret: string
  // Called as the browser leaves for the provider (it is a navigation, so this only notes it).
  onPick?: (p: PublicProvider, e: MouseEvent, key: string) => void
  // The one the browser is leaving for (`kind/slug`): its mark is a spinner.
  pressed?: string
}) {
  return (
    <>
      {providers.map((p) => (
        <a
          key={`${p.kind}/${p.slug}`}
          href={providerStartUrl(p.kind, p.slug, ret)}
          onClick={(e) => onPick?.(p, e, `${p.kind}/${p.slug}`)}
          className={cn(TILE, brandOf(p.icon) === 'apple' && BRAND_BUTTON.apple)}
        >
          {pressed === `${p.kind}/${p.slug}` ? (
            <TileSpinner />
          ) : (
            <ProviderIcon icon={p.icon} color className={TILE_MARK} />
          )}
          <span className={TILE_TEXT}>{signInText(p)}</span>
        </a>
      ))}
    </>
  )
}

// How many ways in a step lists before the rest wait behind a button.
const SHOWN = 3

// Which providers a short list shows. Google and Apple are always among them: Apple asks that its button is prominent
// and needs no scrolling, Google that its own is as prominent as any other provider's. The order stays. `before` is how
// many rows the step lists before them.
export function splitWays(providers: PublicProvider[], passkey: boolean, before = 0) {
  if (before + providers.length + (passkey ? 1 : 0) <= SHOWN)
    return { shown: providers, rest: [], passkeyShown: passkey }
  const always = (p: PublicProvider) => ['google', 'apple'].includes(brandOf(p.icon))
  let free = SHOWN - before - providers.filter(always).length
  const shown = providers.filter((p) => always(p) || free-- > 0)
  return { shown, rest: providers.filter((p) => !shown.includes(p)), passkeyShown: false }
}

// The other ways in under a step's own: a short list, and a button that opens the rest.
export function WaysIn({
  lead,
  passkey,
  providers,
  ...links
}: {
  // A row before the providers, always there: one of those that show.
  lead?: ReactNode
  passkey: ReactNode
} & Parameters<typeof ProviderLinks>[0]) {
  const [open, setOpen] = useState(false)
  const { shown, rest, passkeyShown } = splitWays(providers, !!passkey, lead ? 1 : 0)
  const folded = rest.length > 0 || (!!passkey && !passkeyShown)
  return (
    <div>
      <TileGrid>
        {lead}
        <ProviderLinks providers={shown} {...links} />
        {passkeyShown && passkey}
      </TileGrid>
      {folded && (
        <>
          {/* Before what it opens: the next Tab goes there, and nothing moves under the pointer. */}
          <button type="button" className={`${QUIET} mt-1 w-full`} aria-expanded={open} onClick={() => setOpen(!open)}>
            {ts.login.moreWays}
          </button>
          <Reveal open={open}>
            <div className="pt-1">
              <TileGrid>
                <ProviderLinks providers={rest} {...links} />
                {passkey}
              </TileGrid>
            </div>
          </Reveal>
        </>
      )}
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
    <div className="@container/tiles grid grid-cols-1 gap-2">
      {providers.map((p) => (
        <Button
          key={`${p.kind}/${p.slug}`}
          type="button"
          variant="outline"
          className={providerButtonClass(p.icon)}
          disabled={disabled}
          onClick={() => onPick(p)}
        >
          <ProviderIcon icon={p.icon} color />
          <span className={TILE_TEXT}>{label(p.name)}</span>
        </Button>
      ))}
    </div>
  )
}
