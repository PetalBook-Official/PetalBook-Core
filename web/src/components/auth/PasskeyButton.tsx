import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { api, ApiError } from '@/api/client'
import type { SignInAnswer } from '@/api/types'
import { Button } from '@/components/ui/button'
import { TILE, TILE_MARK, TILE_TEXT, TileSpinner } from './ProviderButtons'
import { goToAppForPasskey, useTenantHost } from '@/lib/orgHost'
import { getCredential, passkeyFailure } from '@/lib/webauthn'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { inShell } from '@/lib/shell'

// Signs in with a passkey: the server's options go to the browser, whose credential goes back (docs/api.md,
// "Passkeys"). With a username the server names that person's passkeys; without one the browser offers the
// ones it has for this site.
export function PasskeyButton({
  username,
  ret,
  onDone,
  onError,
  onBusy,
  disabled,
  tile,
}: {
  username?: string
  ret: string
  onDone: (r: SignInAnswer & { return: string }) => void
  onError: (message: string, e?: unknown) => void
  // A prompt is under way, or no longer.
  onBusy?: (busy: boolean) => void
  disabled?: boolean
  // One tile among the others of the sign-in page's grid, instead of a button of its own.
  tile?: boolean
}) {
  const [busy, setBusy] = useState(false)
  // On an organization's own host a passkey is used on the app's host.
  const tenantHost = useTenantHost()
  const go = async () => {
    if (busy) return
    if (tenantHost) return goToAppForPasskey(tenantHost)
    setBusy(true)
    onBusy?.(true)
    onError('')
    try {
      const { ceremony, options } = await api.passkeyBegin(username?.trim() || undefined)
      const credential = await getCredential(options)
      onDone(await api.passkeyFinish(ceremony, ret, credential))
      return
    } catch (e) {
      if (e instanceof ApiError)
        onError(
          e.code === 'local_login_refused'
            ? ts.login.localRefused
            : e.code === 'rate_limited'
              ? ts.login.rateLimited(t.auth.wait(e.retryAfter ?? 60))
              : e.message,
          e,
        )
      else {
        const why = passkeyFailure(e)
        onError(
          why === 'canceled'
            ? ts.login.passkeyCanceled
            : why === 'unsupported'
              ? inShell()
                ? ts.login.passkeyUnsupportedInApp
                : ts.login.passkeyUnsupported
              : ts.login.passkeyFailed,
          e,
        )
      }
    }
    setBusy(false)
    onBusy?.(false)
  }
  const full = tenantHost ? ts.login.passkeyOnApp(tenantHost.app) : ts.login.passkeyButton
  if (tile)
    return (
      <button
        type="button"
        className={TILE}
        aria-busy={busy || undefined}
        disabled={busy || disabled}
        onClick={() => void go()}
      >
        {busy ? <TileSpinner /> : <KeyRound aria-hidden="true" className={TILE_MARK} />}
        <span className={TILE_TEXT}>{busy ? ts.login.passkeyWorking : full}</span>
      </button>
    )
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-10 w-full min-w-0 gap-2"
      busy={busy}
      disabled={disabled}
      onClick={() => void go()}
    >
      <KeyRound aria-hidden="true" />
      <span className={TILE_TEXT}>{busy ? ts.login.passkeyWorking : full}</span>
    </Button>
  )
}
