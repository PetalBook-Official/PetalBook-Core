import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useAnswerViewRequest, useViewRequests, useViewRequestsRefresh } from '@/api/safeguards'
import { FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { tsg } from '@/i18n/safeguards'
import { absoluteTime } from '@/lib/time'
import { Reveal } from '@/components/ui/motion'

// The person's side of an administrator's view that asks first (docs/api.md, "Administrators' views of people"): while
// a request waits for their answer a dialog offers Agree and Decline. It is read when the app loads and again when the
// bell's count of unread notices goes up, and "Decide later" leaves it to the notice (which has the same two answers).
export function ViewRequestPrompt() {
  const q = useViewRequests()
  useViewRequestsRefresh()
  const answer = useAnswerViewRequest()
  const [later, setLater] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState('')
  const next = q.data?.requests.find((r) => !later.has(r.id))
  if (!next) return null
  const reply = (agree: boolean) => {
    setError('')
    answer.mutate(
      { id: next.id, agree },
      {
        onSuccess: () => toast.success(agree ? tsg.consent.agreed : tsg.consent.declined),
        onError: (e) => {
          const gone = e instanceof ApiError && (e.status === 404 || e.status === 409)
          if (gone) toast.message(tsg.consent.gone)
          else setError(e instanceof ApiError ? e.message || tsg.consent.failed : tsg.consent.failed)
        },
      },
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && setLater(new Set([...later, next.id]))}>
      <DialogContent sheet className="sm:max-w-md" data-slot="view-request-dialog">
        <DialogHeader>
          <DialogTitle className="break-words">{tsg.consent.title(next.by.name)}</DialogTitle>
          <DialogDescription>{tsg.consent.body}</DialogDescription>
        </DialogHeader>
        {next.reason !== '' && (
          <p className="min-w-0 text-sm break-words">
            <span className="font-medium">{tsg.consent.reason}</span>
            {': '}
            {next.reason}
          </p>
        )}
        <div className="flex flex-col">
          <p className="text-xs text-muted-foreground">{tsg.consent.deadline(absoluteTime(next.startsAt))}</p>
          <Reveal open={!!error}>
            <div className="pt-4">
              <FormMessage>{error}</FormMessage>
            </div>
          </Reveal>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => setLater(new Set([...later, next.id]))}>
            {tsg.consent.later}
          </Button>
          <Button
            type="button"
            variant="outline"
            busy={answer.isPending && answer.variables?.agree === false && tsg.consent.decline}
            disabled={answer.isPending}
            onClick={() => reply(false)}
          >
            {tsg.consent.decline}
          </Button>
          <Button
            type="button"
            busy={answer.isPending && answer.variables?.agree === true && tsg.consent.agree}
            disabled={answer.isPending}
            onClick={() => reply(true)}
          >
            {tsg.consent.agree}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
