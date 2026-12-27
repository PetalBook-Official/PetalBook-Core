// A phone's app has a second place beside the account, the pages of this device (docs/design/apps.md §6.8). This is what
// the pages before the app need to know of it.
import { useQuery } from '@tanstack/react-query'
import { ApiError, signedInMark } from '@/api/client'
import { inDevicePlace, inPhoneApp, has, listPlaces, openPlace, type Place } from '@/lib/shell'
import { te } from '@/i18n/entry'
import { toast } from 'sonner'

// The shell answers from the device. A page does not wait on one that does not.
export const PLACES_WAIT_MS = 2000

async function places(): Promise<Place[]> {
  let late: ReturnType<typeof setTimeout> | undefined
  const none = new Promise<Place[]>((done) => (late = setTimeout(done, PLACES_WAIT_MS, [])))
  return Promise.race([listPlaces(), none]).finally(() => clearTimeout(late))
}

export interface DevicePlace {
  // The place of this device, where the page is a phone app's account place and its shell names one.
  local: Place | undefined
  // Nobody is signed in on this device, as far as it was told.
  nobody: boolean
  // The shell has not answered yet.
  pending: boolean
}

export function useDevicePlace(): DevicePlace {
  const asks = inPhoneApp() && !inDevicePlace() && has('places.list')
  const list = useQuery({ queryKey: ['places'], queryFn: places, enabled: asks, staleTime: 0 })
  const mark = signedInMark()
  return {
    local: asks ? list.data?.find((p) => p.kind === 'local') : undefined,
    // (A mark that cannot be read says nothing.)
    nobody: (mark === '' || mark === null) && !list.data?.some((p) => p.kind === 'account' && p.used),
    pending: asks && list.isPending,
  }
}

// No answer of the server's, or a fault of its own: not a refusal, which is said as it is.
export const unanswered = (e: unknown): boolean => e instanceof ApiError && (e.status === 0 || e.status >= 500)

export async function openDevicePages(local: Place): Promise<void> {
  if (!(await openPlace(local.id))) toast.error(te.failed, { id: 'places' })
}
