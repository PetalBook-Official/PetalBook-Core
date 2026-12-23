import { useEffect, useState } from 'react'
import { Eye, LogOut } from 'lucide-react'
import { forgetUser } from '@/api/client'
import { manageApi } from '@/api/manage'
import type { ViewAsInfo } from '@/api/types'
import { RowMenuButton, onBanner } from '@/components/layout/AppMenuButton'
import { Button } from '@/components/ui/button'
import { forgetViewAs, leaveView, minutesLeft, viewAsReturn } from '@/lib/viewAs'
import { useTitleBanner } from '@/lib/titleBar'
import { t } from '@/i18n'

// Leaves the view: the server forgets it (asked without the view's header, as the administrator), and the tab goes back
// to the console page it was started from (lib/viewAs: the person's page, in the scope it was opened in).
export async function exitViewAs(user: string, leave: (back: string) => void = leaveView): Promise<void> {
  const back = viewAsReturn()
  forgetViewAs()
  // Else the request is taken for the viewed person's, and not sent in the administrator's name.
  forgetUser()
  try {
    await manageApi.endViewAs(user)
  } catch {
    // It ends by itself within the hour; the tab leaves it either way.
  }
  leave(back)
}

// The bar of a tab that views the app as a person: above everything, in the safe area at the top, and it cannot be
// dismissed. Its height is --viewas-h (index.css), which the top bar and the sidebar leave room for.
export function ViewAsBanner({
  view,
  user,
  name,
  leave = leaveView,
}: {
  view: ViewAsInfo
  user: string
  name: string
  // How the tab leaves once the view is ended, for the address it goes back to (a test watches it instead).
  leave?: (back: string) => void
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const titleRow = useTitleBanner()
  const left = t.viewAs.left(minutesLeft(view.until, now))
  return (
    <div
      {...titleRow}
      role="region"
      aria-label={t.viewAs.region}
      data-slot="view-as-banner"
      className="pb-fade fixed inset-x-0 top-0 z-50 flex h-(--viewas-h) items-center gap-2 bg-violet-700 pt-[env(safe-area-inset-top)] pr-[max(0.5rem,env(safe-area-inset-right),var(--tb-r,0px))] pl-[max(0.75rem,env(safe-area-inset-left),var(--tb-l,0px))] text-sm text-white shadow-sm dark:bg-violet-900"
    >
      {'ref' in titleRow && <RowMenuButton className={onBanner} />}
      <Eye className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-medium">{t.viewAs.viewing(name)}</span>
        <span aria-hidden="true"> · </span>
        <span>{t.viewAs.readOnly}</span>
        <span className="max-sm:sr-only">
          <span aria-hidden="true"> · </span>
          {left}
        </span>
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void exitViewAs(user, leave)}
        aria-label={t.viewAs.exitLabel}
        className="shrink-0 border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white max-sm:size-8 max-sm:px-0 dark:border-white/30 dark:bg-transparent dark:hover:bg-white/15"
      >
        <LogOut aria-hidden="true" />
        <span className="max-sm:sr-only">{t.viewAs.exit}</span>
      </Button>
    </div>
  )
}

// In place of the app when the view is over (its hour, a restart, the key lost, or the server no longer knows it).
export function ViewAsEnded() {
  const back = () => {
    const to = viewAsReturn()
    forgetViewAs()
    window.location.replace(to)
  }
  return (
    <main
      data-slot="view-as-ended"
      className="pb-fade flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center"
    >
      <Eye className="size-8 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
      <h1 className="text-lg font-medium">{t.viewAs.endedTitle}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t.viewAs.endedBody}</p>
      <Button type="button" onClick={back}>
        {t.viewAs.back}
      </Button>
    </main>
  )
}
