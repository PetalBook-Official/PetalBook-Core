import { ApiError } from '@/api/client'
import { ta } from '@/i18n/admin'

// What a refusal of an administration call means, in plain words.
export function actionError(e: unknown): string {
  const text = ta.spaces.errors
  if (!(e instanceof ApiError)) return ta.spaces.failed
  switch (e.code) {
    case 'personal_space':
      return text.personalSpace
    case 'user_not_found':
      return text.userNotFound
    case 'user_disabled':
      return text.userDisabled
    case 'busy':
      return text.busy
    case 'not_found':
      return text.notFound
    default:
      return e.message || ta.spaces.failed
  }
}
