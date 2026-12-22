import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { applySession } from '@/api/hooks'
import { flushAllSaves } from '@/editor/saveController'
import { syncedPrefs } from '@/lib/syncedPrefs'
import { t } from '@/i18n'

// Signs the person out, and goes to the sign-in page.
export function useSignOut(): () => Promise<void> {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return async () => {
    // What is typed goes to the server first, if it will take it within a few
    // seconds; the browser's own draft keeps whatever does not make it.
    await Promise.race([flushAllSaves(), new Promise((r) => setTimeout(r, 4000))]).catch(() => undefined)
    // What was set since the last batch goes to the person's file before the session ends.
    await Promise.race([syncedPrefs()?.flush(), new Promise((r) => setTimeout(r, 2000))]).catch(() => undefined)
    let idp: string | null
    try {
      idp = await api.logout()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.auth.failed)
      return
    }
    void syncedPrefs()?.reset()
    applySession(qc, null)
    // A SAML identity provider's own logout comes next, and sends the browser back to the sign-in page.
    if (idp) return window.location.assign(idp)
    navigate('/login', { replace: true })
  }
}
