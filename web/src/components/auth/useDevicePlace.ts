// An app can have a second place beside the account, the pages of this device (docs/design/apps.md §6.8). This is what the
// pages before the app need to know of it.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError, signedInMark } from '@/api/client'
import { apiErrorText } from '@/i18n/apiErrors'
import { hasPlaces, inLocalPlace, listPlaces, openPlace, type Place } from '@/lib/shell'
import { te } from '@/i18n/entry'
import { toast } from 'sonner'

// The shell answers from the device, on a slow phone that starts after seconds. A page waits this long before it goes on
// without the answer, which still counts when it comes.
const PLACES_WAIT_MS = 2000

export interface DevicePlace {
  // The place of this device, where the page is an account place and the shell names one.
  local: Place | undefined
  // Nobody is signed in on this device, as far as it was told.
  nobody: boolean
  // The shell has not answered yet, and may still be waited for.
  pending: boolean
}

export function useDevicePlace(): DevicePlace {
  const asks = !inLocalPlace() && hasPlaces()
  const list = useQuery({ queryKey: ['places'], queryFn: listPlaces, enabled: asks, staleTime: 0 })
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (!asks) return
    const late = setTimeout(() => setWaited(true), PLACES_WAIT_MS)
    return () => clearTimeout(late)
  }, [asks])
  const mark = signedInMark()
  return {
    local: asks ? list.data?.find((p) => p.kind === 'local') : undefined,
    // (A mark that cannot be read says nothing.)
    nobody: (mark === '' || mark === null) && !list.data?.some((p) => p.kind === 'account' && p.used),
    pending: asks && list.isPending && !waited,
  }
}

// No answer of the server's, or a fault of its own: not a refusal, which is said as it is.
export const unanswered = (e: unknown): boolean => e instanceof ApiError && (e.status === 0 || e.status >= 500)

export async function openDevicePages(local: Place): Promise<void> {
  const now = await openPlace(local.id)
  if (now !== 'opened') toast.error((now === 'newer' && apiErrorText('newer', {})) || te.failed, { id: 'places' })
}
