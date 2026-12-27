import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { hasFolders } from '@/lib/localSpaces'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { NewLocalSpaceDialog } from './NewLocalSpaceDialog'

// What the engine of several local spaces shows when there is none: every space was removed, and "My notes" is made
// only once, on the first start. The sidebar's switcher can make one too; this says so in the middle of the page.
export function FirstSpace() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const session = useSession().data
  return (
    <div className="mx-auto flex min-h-[60dvh] w-full max-w-md flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <h1 className="font-heading text-xl font-semibold break-words">{t.spaces.emptyTitle}</h1>
      <p className="text-sm text-muted-foreground">
        {hasFolders(session) ? t.spaces.emptyBody : t.spaces.emptyBodyNew}
      </p>
      <Button onClick={() => setOpen(true)}>{t.spaces.emptyAction}</Button>
      <NewLocalSpaceDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={(space) => navigate(spaceUrls(space.id).home())}
      />
    </div>
  )
}
