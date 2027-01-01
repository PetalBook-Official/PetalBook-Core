import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { apiErrorText } from '@/i18n/apiErrors'
import { tor } from '@/i18n/ownRepo'
import { ts } from '@/i18n/storage'

// The refusals of server storage (docs/api.md, "Server storage") in the page's
// language, for the places that show a failure of a read or a write: an old
// version that is not on the server, a space being restored, a space that is
// read only, an upload over the limit. Undefined for any other failure, which
// keeps the server's own message.
export function storageErrorMessage(e: unknown): string | undefined {
  if (!(e instanceof ApiError)) return undefined
  const body = (e.body ?? {}) as {
    fetching?: boolean
    phase?: string
    deadline?: string
    reason?: string
    about?: string
  }
  const text = ts.errors
  switch (e.code as string) {
    case 'not_cached':
      return body.fetching ? text.fetching : text.notCached
    case 'restoring': {
      // Waiting for its turn (a restore or a rebuild of the index), or being rebuilt.
      if (body.phase === 'waiting' || body.phase === 'rebuilding') return text.preparing[body.phase]
      const phases = text.phases as Record<string, string>
      return text.restoring(phases[body.phase ?? ''] ?? body.phase ?? '')
    }
    case 'remote_required':
      // About the attachments alone: the space itself is written as before.
      if (body.about === 'assets') return apiErrorText('remote_required', { about: body.about, reason: body.reason })
      // Past its day, or no reason given: the space's last day is what there is to say.
      return body.reason && body.reason !== 'overdue'
        ? apiErrorText('remote_required', { reason: body.reason })
        : text.remoteRequired(body.deadline)
    case 'space_full':
      // Without a number it is said to somebody who has only a link: the error's own text says it.
      return e.serverMessage && !/\d/.test(e.serverMessage) ? undefined : text.spaceFull
    default:
      return undefined
  }
}

// A write refused because the attachments alone have no repository yet: connecting one is what helps.
export const attachmentsRefused = (e: unknown): boolean => {
  if (!(e instanceof ApiError) || (e.code as string) !== 'remote_required') return false
  const body = (e.body ?? {}) as { about?: string; reason?: string }
  return body.about === 'assets' && body.reason !== 'one_way' && body.reason !== 'not_accepted'
}

// The text of an error, the storage kind in the page's language and any other as the server wrote it.
export const errorText = (e: unknown, fallback = ''): string =>
  storageErrorMessage(e) ?? (e instanceof Error ? e.message : fallback)

// What an editor says of a file refused so: one sentence and the way to connect, once however many files were.
export function sayAttachmentsRefused(connect: () => void) {
  toast.error(apiErrorText('remote_required', { about: 'assets' }), {
    id: 'attachments-refused',
    action: { label: tor.assets.connect, onClick: connect },
  })
}
