import { apiErrorText } from '@/i18n/apiErrors'
import { ts } from '@/i18n/signin'

// Why a sign-in through a provider did not work, by the code it ended with: that of `?sso_error=`, or of an app's
// (docs/api.md, "The sign-in of an app"), which can be one of any request. Own keys only: `constructor` is no message.
export function signInFailure(code: string | null | undefined): string {
  if (!code) return ts.ssoErrors.unknown
  return Object.hasOwn(ts.ssoErrors, code) ? ts.ssoErrors[code] : (apiErrorText(code, {}) ?? ts.ssoErrors.unknown)
}
