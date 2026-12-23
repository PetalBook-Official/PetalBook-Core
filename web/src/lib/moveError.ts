import { ApiError } from '@/api/client'
import { tm } from '@/i18n/moves'
import { momentText } from '@/lib/time'

// What a refused move says (docs/api.md, "When the mode changes"): the refusals of its own in their own words; `busy`
// and `conflict` also say why, as the server does.
export function moveError(e: unknown, fallback: string = tm.moveFailed): string {
  if (!(e instanceof ApiError)) return fallback
  switch (e.code) {
    case 'no_storage_target':
      return tm.errors.no_storage_target
    case 'no_site_storage':
      return tm.errors.no_site_storage
    case 'setting_restricted':
      return tm.errors.setting_restricted
    case 'space_full':
      return tm.errors.space_full
    case 'quota_exceeded':
      return tm.errors.quota_exceeded
    case 'move_cooldown': {
      const at = (e.body as { retryAt?: unknown } | undefined)?.retryAt
      return typeof at === 'string' && momentText(at) ? tm.offer.cooldown(momentText(at)) : e.message
    }
    case 'busy':
      return tm.errors.busy(e.serverMessage ?? '')
    case 'conflict':
      return tm.errors.conflict(e.serverMessage ?? '')
    case 'forbidden':
      return tm.errors.forbidden
    case 'not_found':
      return tm.errors.not_found
    default:
      return e.message || fallback
  }
}
