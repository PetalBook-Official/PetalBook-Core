// The frame of a shared page shown alone: its bar (ReaderBar), the page, and the site's links under it (ReaderFoot). No sidebar, and nothing of any space.

import type { ReactNode } from 'react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import { ReaderBar } from './ReaderBar'
import { ReaderFoot } from './ReaderFoot'
import { useStatusSlot } from './statusSlot'
import { t } from '@/i18n'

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
  const status = useStatusSlot()
  useOfflineBarPlace()
  useDocumentTitle(title ? `${title} · ${t.appName}` : t.appName)
  return (
    <div
      data-slot="reader"
      className="flex min-h-svh flex-1 flex-col bg-background group-data-[keyboard-shell]/shell:min-h-0 text-foreground"
    >
      <ReaderBar back={back} onSignIn={onSignIn} status={status} />
      <main className="flex min-w-0 flex-1 flex-col group-data-[keyboard-shell]/shell:min-h-0">
        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
      <ReaderFoot />
    </div>
  )
}
