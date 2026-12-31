// General access among the members of a space: the same choice as in the Share dialog, its question in a dialog of
// its own, and, for a space open by its link, the way to that dialog. Nothing for a space that cannot be opened: a
// personal one, or one of no organization on a server without links of spaces.

import { useState } from 'react'
import { useSession } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { SettingsSection } from '@/components/settings/SettingsParts'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { onButton } from '@/i18n/menuWords'
import { isLinkStep } from '@/lib/pageAddress'
import { ShareDialog } from './ShareDialog'
import { useCanShare } from './ShareButton'
import { tsh } from '@/i18n/sharing'
import { GeneralAccessField, useGeneralControl } from './GeneralAccess'

export function MembersAccess({ space }: { space: SpaceInfo }) {
  // Its section is there from the start, so the members below do not move when it is read.
  const accounts = useSession().data?.mode === 'accounts' && !space.personal
  const control = useGeneralControl(space, accounts)
  const shared = control.query.data
  const q = control.question
  const busy = control.sent !== null
  const [sharing, setSharing] = useState(false)
  const canShare = useCanShare()
  if (!accounts || (shared && !shared.organization && shared.canLink === undefined)) return null
  const linked = !!shared && isLinkStep(shared.general.who) && !!shared.link
  return (
    <>
      <SettingsSection title={tsh.general} id="general-access-heading">
        <div className="grid max-w-md justify-items-start gap-2">
          <div className="w-full min-w-0">
            <GeneralAccessField control={control} />
          </div>
          {/* The link, its end and who opened it are in the dialog. */}
          <Reveal open={linked && canShare}>
            <Button type="button" variant="outline" onClick={() => setSharing(true)}>
              {onButton(tsh.share)}
            </Button>
          </Reveal>
        </div>
      </SettingsSection>
      {canShare && <ShareDialog open={sharing} onOpenChange={setSharing} space={space} />}
      <AlertDialog open={control.asking !== null} onOpenChange={(o) => !o && !busy && control.cancel()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{q.title}</AlertDialogTitle>
            <AlertDialogDescription>{q.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{tsh.cancel}</AlertDialogCancel>
            <Button type="button" busy={busy} onClick={control.confirm}>
              {q.confirm}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
