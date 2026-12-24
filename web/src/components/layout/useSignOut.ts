import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { applySession } from '@/api/hooks'
import { flushAllSaves } from '@/editor/saveController'
import { didNotLeave, mayLeave, withoutAsking } from '@/lib/leaving'
import { actingPersonId } from '@/lib/currentPerson'
import { keepMadeFor } from '@/lib/currentTenant'
import { syncedPrefs } from '@/lib/syncedPrefs'
import { t } from '@/i18n'

// Signs the person out, and goes to the sign-in page. `signal`: aborted when the dialog it was begun in is gone, which
// takes back what the page behind asks about; what comes after the answer goes on.
export function useSignOut(): (signal?: AbortSignal) => Promise<void> {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return async (signal) => {
    // The session to end is this person's: the answer and the saving take a while, and another may sign in meanwhile.
    const madeFor = keepMadeFor()
    const who = actingPersonId()
    // Asked before anything ends: a refusal leaves the session and the page as they are.
    if (!(await mayLeave(signal, true))) return
    if (actingPersonId() !== who) return didNotLeave()
    // What is typed goes to the server first, if it will take it within a few
    // seconds; the browser's own draft keeps whatever does not make it.
    await Promise.race([flushAllSaves(), new Promise((r) => setTimeout(r, 4000))]).catch(() => undefined)
    // What was set since the last batch goes to the person's file before the session ends.
    await Promise.race([syncedPrefs()?.flush(), new Promise((r) => setTimeout(r, 2000))]).catch(() => undefined)
    if (actingPersonId() !== who) return didNotLeave()
    let idp: string | null
    try {
      idp = await madeFor(() => api.logout())
    } catch (e) {
      didNotLeave()
      if (actingPersonId() !== who) return
      toast.error(e instanceof Error ? e.message : t.auth.failed)
      return
    }
    syncedPrefs()?.reset()
    applySession(qc, null)
    // A SAML identity provider's own logout comes next, and sends the browser back to the sign-in page.
    if (idp) return window.location.assign(idp)
    withoutAsking(() => void navigate('/login', { replace: true }))
  }
}
