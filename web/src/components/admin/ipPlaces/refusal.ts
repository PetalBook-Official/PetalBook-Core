import { ApiError } from '@/api/client'
import { tip } from '@/i18n/ipPlaces'
import { settingError } from '../settings/draft'
import { partId } from './control'

// The field a refusal of the server is about, and what is said under it.
export function refusalOf(e: unknown): { field: string; text: string } {
  const body = e instanceof ApiError ? (e.body as { field?: unknown; reason?: unknown } | undefined) : undefined
  const field = typeof body?.field === 'string' ? body.field.replace(/^online\.fields\..*/, 'online.fields') : ''
  const text = body?.reason === 'host_not_public' ? tip.panel.hostNotPublic : settingError(e)
  return { field, text: text || tip.panel.saveFailedOther }
}

// The id a message about `field` is kept under: its own where the page shows the field, else the one at the foot.
export function placeOfMessage(field: string): string {
  const id = partId(field || 'other')
  return document.querySelector(`[data-setting-id="${CSS.escape(id)}"]`) ? id : partId('other')
}
