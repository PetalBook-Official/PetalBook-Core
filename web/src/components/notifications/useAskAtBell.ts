import { canPush } from '@/lib/pushSubscription'
import { askAtFirstPress } from '@/lib/webPush'
import { usePushPrefs } from './usePushPrefs'

// To be called by the press on the bell, or on a phone's entry for notifications: where the browser was never asked
// about them, the person's first such press asks (lib/webPush). The press does what it does all the same.
export function useAskAtBell(): () => void {
  const push = usePushPrefs()
  return () => {
    if (push.who && !push.pending) askAtFirstPress(push.who, canPush() === 'yes' && push.offered.webpush === 'on')
  }
}
