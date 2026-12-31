// A page an address of the person's was invited to: who shares it and what it gives, and the two answers. Nothing of the
// page is known before it is accepted (docs/api.md, "Inviting an address").

import { useState } from 'react'
import { useNavigate } from 'react-router'
import { MailOpen } from 'lucide-react'
import { toast } from 'sonner'
import { useAnswerInvitation } from '@/api/pageSharing'
import type { PageInvitation } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { RowMenu } from '@/components/people/RowMenu'
import { usePersonActions } from '@/components/people/usePersonActions'
import { tbl } from '@/i18n/blocking'
import { Button } from '@/components/ui/button'
import { failureText } from '@/lib/failure'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { ShareNotice } from './Notice'

export function Invited({
  space,
  page,
  invitation,
  onAccepted,
}: {
  space: string
  page: string
  invitation: PageInvitation
  onAccepted: () => void
}) {
  const answer = useAnswerInvitation()
  const navigate = useNavigate()
  const [failed, setFailed] = useState('')
  const words = tps.reader
  const person = usePersonActions()
  const actions = person.actions({ id: invitation.byId, name: invitation.by })
  const say = async (yes: boolean) => {
    setFailed('')
    try {
      await answer.mutateAsync({ space, page, yes })
      if (yes) return onAccepted()
      toast.success(words.declined)
      void navigate('/', { replace: true })
    } catch (e) {
      setFailed(t.fmt.labeled(words.answerFailed, failureText(e)))
    }
  }
  return (
    <ShareNotice
      icon={MailOpen}
      title={words.invitedTitle(invitation.by)}
      text={words.invitedText(invitation.email, invitation.access === 'edit')}
    >
      <Button
        type="button"
        variant="outline"
        busy={answer.isPending && answer.variables?.yes === false && words.decline}
        disabled={answer.isPending}
        onClick={() => void say(false)}
      >
        {words.decline}
      </Button>
      <Button type="button" busy={answer.isPending && answer.variables?.yes} onClick={() => void say(true)}>
        {words.accept}
      </Button>
      <p className="basis-full text-xs text-muted-foreground">
        {tbl.members.acceptNote(invitation.by, invitation.email)}
      </p>
      {actions.length > 0 && <RowMenu label={tbl.invites.more(invitation.by)} actions={actions} />}
      {person.dialogs}
      <FormNotice className="basis-full">{failed}</FormNotice>
    </ShareNotice>
  )
}
