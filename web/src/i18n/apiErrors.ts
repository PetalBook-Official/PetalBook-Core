// The words for the error codes the server sends, in the language of the page. The list of codes is
// errorCodes.json, which a Go test keeps equal to the codes in the server's source; apiErrors.test.ts fails when a
// code on it has no text in either language.

import { apiErrorsEn } from './apiErrors/en-US.ts'
import { apiErrorsZhCN } from './apiErrors/zh-CN.ts'
import type { ApiErrorTexts, ErrorParams } from './apiErrorsTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { t } from './index.ts'
import { inPlace } from '../lib/place.ts'

export type { ApiErrorTexts, ErrorParams }
const texts: ApiErrorTexts = pick({ 'en-US': apiErrorsEn, 'zh-CN': apiErrorsZhCN, 'zh-TW': zhTW.apiErrorsZhTW })

// Codes whose server sentence says what exactly is wrong with a request ("limit is a number from 1 to 200"): the
// client cannot list those. The English page shows the sentence; a Chinese page shows the text of the code and
// the sentence after it, so the detail is not lost.
export const DETAIL_CODES: ReadonlySet<string> = new Set([
  'invalid',
  'conflict',
  'forbidden',
  'provider_refused',
  'provider_error',
  'busy',
  'unavailable',
  'push_failed',
  'quota_exceeded',
])

const inBrackets = (own: string, detail: string) => `${own}（${detail}）`
const withDetail = pick<(own: string, detail: string) => string>({
  'en-US': (_own, detail) => detail,
  'zh-CN': inBrackets,
  'zh-TW': inBrackets,
})

// What to tell a person about an error of this code, or undefined when the client has no text for it (the caller then
// shows what the server said).
export function apiErrorText(code: string, params: ErrorParams, serverMessage?: string): string | undefined {
  // Who has a space by its link is told no number, by the server's own sentence too: a full space is all there is to say.
  if (code === 'space_full' && serverMessage && !/\d/.test(serverMessage)) return apiErrorText('quota_exceeded', {})
  const text = Object.hasOwn(texts, code) ? texts[code] : undefined
  if (text === undefined) return undefined
  let own = typeof text === 'function' ? text(params) : text
  if (code === 'internal') own = inPlace(own, t.local.internal)
  if (!serverMessage || !DETAIL_CODES.has(code)) return own
  return withDetail(own, serverMessage)
}
