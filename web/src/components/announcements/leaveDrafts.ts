// The announcement drafts that are not saved, for what asks before the app is left by other means than closing the
// window (lib/leaving). The editor's saver says how many; the question stands above every page, since a draft goes on
// being saved after its page was left.
import { useEffect, type ReactNode } from 'react'
import { useQuestion } from '@/components/ui/question'
import { tt } from '@/i18n/tenants'
import { onMayLeave } from '@/lib/leaving'

// `agreed`: the person has said yes, so closing the window does not ask again, until what was begun has failed.
export const leaveDrafts = { count: () => 0, agreed: false }

export function useDraftsLeaveQuestion(): ReactNode {
  const { ask, withdraw, question } = useQuestion()
  useEffect(
    () =>
      onMayLeave(
        async (signal) => {
          const n = leaveDrafts.count()
          if (n === 0) return true
          signal?.addEventListener('abort', withdraw, { once: true })
          const { title, text } = tt.settings.leaveUnsaved
          const yes = await ask({ title: title(n), text })
          signal?.removeEventListener('abort', withdraw)
          if (signal?.aborted) return false
          return (leaveDrafts.agreed = yes)
        },
        () => (leaveDrafts.agreed = false),
      ),
    [ask, withdraw],
  )
  return question
}
