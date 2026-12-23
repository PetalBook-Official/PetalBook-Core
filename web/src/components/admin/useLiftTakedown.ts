import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { useSetPublishingTakedown } from '@/api/admin'
import { ApiError } from '@/api/client'
import { keys } from '@/api/hooks'
import { ta } from '@/i18n/admin'
import { tp } from '@/i18n/publish'
import { actionError } from './spaceActionError'

// Lifts an administrator's takedown at once and says how it went.
export function useLiftTakedown() {
  const takedown = useSetPublishingTakedown()
  const client = useQueryClient()
  return async (id: string, words: (e: unknown) => string = actionError) => {
    try {
      await takedown.mutateAsync({ id, reason: null })
      toast.success(tp.admin.lifted)
    } catch (e) {
      const said = words(e)
      toast.error(said === ta.spaces.failed ? tp.admin.liftFailed : said)
      // The site took it down since the list was read: what the row says and offers is old.
      if (e instanceof ApiError && e.code === 'site_decision')
        void client.invalidateQueries({ queryKey: keys.adminSpaces })
    }
  }
}
