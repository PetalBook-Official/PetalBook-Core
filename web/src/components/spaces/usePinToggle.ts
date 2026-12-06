import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { usePinSpace } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { MAX_PINNED } from '@/lib/spaceList'
import { t } from '@/i18n'

// Pins a space that is not pinned and unpins one that is, and says so when it cannot (at the limit, or on an answer
// that is not the server's). The list shows the change at once and is read again after.
export function usePinToggle(): (space: SpaceInfo) => void {
  const pin = usePinSpace()
  return (space) => {
    const pinned = !space.pinned
    pin.mutate(
      { id: space.id, pinned },
      {
        onError: (e) =>
          toast.error(
            e instanceof ApiError && e.code === 'pin_limit'
              ? t.spaces.pinLimit(MAX_PINNED)
              : pinned
                ? t.spaces.pinFailed
                : t.spaces.unpinFailed,
          ),
      },
    )
  }
}
