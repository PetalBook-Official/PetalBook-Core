// What the app shows, once a text that waited on this device is on the server (draftSender.ts).

import type { QueryClient } from '@tanstack/react-query'
import { invalidateDraftLabels, invalidateListings } from '@/api/hooks'
import { currentTenantId } from '@/lib/currentTenant'
import { noteWrote, wroteKey } from '@/lib/homePrefs'
import { remindersChanged } from '@/lib/reminders'
import { clientOfTenant } from '@/lib/tenantClient'

const clientHere = (qc: QueryClient): QueryClient => {
  const tenant = currentTenantId()
  return (tenant && clientOfTenant(tenant)) || qc
}

export function draftSent(qc: QueryClient, user: string | undefined, space: string, page: string): void {
  noteWrote(wroteKey(user, space), page)
  // The lists name a page by its draft, and so do the reminders.
  remindersChanged()
  void invalidateDraftLabels(clientHere(qc), space)
}
// A quick note became a page.
export const noteSent = (qc: QueryClient, space: string): void => void invalidateListings(clientHere(qc), space)
