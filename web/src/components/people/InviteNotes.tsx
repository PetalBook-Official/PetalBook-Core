// Under the role of the dialogs that invite: what an address that is chosen means.

import { Reveal } from '@/components/ui/motion'
import { tbl } from '@/i18n/blocking'
import { inviteNotes, type Adding } from './inviteRules'

export function InviteNotes({ address, adding }: { address: boolean; adding?: Adding }) {
  return (
    <Reveal open={address && !!adding}>
      {address && adding && (
        <div className="grid gap-1.5 text-xs break-words text-muted-foreground" data-slot="invite-notes">
          <p>{tbl.members.ownerLater}</p>
          {inviteNotes(adding).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </Reveal>
  )
}
