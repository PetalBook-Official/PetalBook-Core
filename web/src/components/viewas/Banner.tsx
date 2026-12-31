import { useEffect, useState } from 'react'
import { Eye } from 'lucide-react'
import { forgetUser } from '@/api/client'
import { manageApi } from '@/api/manage'
import type { ViewAsInfo } from '@/api/types'
import { Notice } from '@/components/layout/Notice'
import { Button } from '@/components/ui/button'
import { forgetViewAs, leaveView, minutesLeft, viewAsReturn } from '@/lib/viewAs'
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

// The notice of a tab that views the app as a person: it comes before every other and cannot be put away.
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
  return (
    <Notice
      kind="view-as"
      tone="view"
      role="region"
      label={t.viewAs.region}
      slot="view-as-banner"
      icon={<Eye />}
      text={
        <>
          {t.viewAs.viewing(name)}
          <span aria-hidden="true"> · </span>
          {t.viewAs.readOnly}
          <span className="max-sm:sr-only">
            <span aria-hidden="true"> · </span>
            {t.viewAs.left(minutesLeft(view.until, now))}
          </span>
        </>
      }
      actions={[{ label: t.viewAs.exit, name: t.viewAs.exitLabel, onClick: () => void exitViewAs(user, leave) }]}
    />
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
      className="pb-fade flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center"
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
