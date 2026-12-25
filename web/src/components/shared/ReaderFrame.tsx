// The frame of a shared page shown alone: a plain bar with the product's name and one way on. No sidebar, and nothing of
// any space.

import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/api/hooks'
import { Logo } from '@/components/brand/Logo'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { LanguageToggle } from '@/components/layout/LanguageMenu'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { loginUrl } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import { useStatusSlot } from './statusSlot'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'

export function ReaderFrame({
  title,
  back,
  onSignIn,
  children,
}: {
  // The page's title, for the window's; null: the product's name alone.
  title: string | null
  // Where a sign-in comes back to.
  back: string
  onSignIn?: () => void
  children: ReactNode
}) {
  const session = useSession().data
  const status = useStatusSlot()
  useOfflineBarPlace()
  useDocumentTitle(title ? `${title} · ${t.appName}` : t.appName)
  return (
    <div
      data-slot="reader"
      className="flex min-h-svh flex-1 flex-col bg-background [--topbar-h:calc(3.5rem+var(--viewas-h))] group-data-[keyboard-shell]/shell:min-h-0 text-foreground"
    >
      <header
        data-stands="frame"
        className="sticky top-0 z-10 flex min-h-14 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background/95 py-2 pr-[max(0.75rem,var(--safe-right))] pl-[max(0.75rem,var(--safe-left))] pt-[max(0.5rem,var(--safe-top),calc(var(--viewas-h)+0.5rem))] backdrop-blur"
      >
        {/* In the narrowest window beside the system's buttons there is room for one of the two, and one row. */}
        <Logo className={session?.user ? 'max-[359px]:in-data-window-controls:hidden' : undefined} />
        {/* On a phone the button of an account says the name: with it here too, the bar would take two rows. */}
        <span
          className={cn(
            'grow text-sm font-semibold whitespace-nowrap max-[359px]:in-data-window-controls:sr-only',
            session?.user && 'max-sm:sr-only',
          )}
        >
          {t.appName}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <div ref={status} className="flex shrink-0 empty:hidden" />
          <LanguageToggle />
          <ThemeToggle />
          {session?.mode === 'accounts' &&
            (session.user ? (
              <Button variant="outline" nativeButton={false} render={<Link to="/" />}>
                {tps.reader.openApp}
              </Button>
            ) : (
              <Button variant="outline" nativeButton={false} render={<Link to={loginUrl(back)} onClick={onSignIn} />}>
                {tps.reader.signIn}
              </Button>
            ))}
        </div>
      </header>
      <main className="flex min-w-0 flex-1 flex-col group-data-[keyboard-shell]/shell:min-h-0">
        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
    </div>
  )
}
