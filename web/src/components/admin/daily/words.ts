import { ApiError } from '@/api/client'
import { t } from '@/i18n'
import { ta } from '@/i18n/admin'
import { dailyCodeMessage } from '../dailyCodes'

export const d = ta.daily
// The server says why it refused with a code (and what it is about); it is put in the language of the page here.
// A code that is not known shows the server's own words.
export const localised = (r: Parameters<typeof dailyCodeMessage>[0]) => dailyCodeMessage(r, d)
export const message = (e: unknown) =>
  e instanceof ApiError && (e.reason || e.code === 'invalid' || e.code === 'not_found' || e.code === 'rate_limited')
    ? (localised(e.reason) ?? e.message)
    : t.fmt.labelled(d.failed, e instanceof Error ? e.message : '')
