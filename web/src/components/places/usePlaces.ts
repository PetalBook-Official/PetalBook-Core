// The other place of an app, and the way there (docs/design/apps.md §6.8, "Places and accounts"): from this
// device's pages to the account, and from the account to the pages on this device once they have been used. A browser
// has one place and nothing of this.

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { onceSavesHadTheirTime, onScreenAlone } from '@/editor/leaveRule'
import { flushAllSaves } from '@/editor/saveController'
import { notesSaved } from '@/lib/capture'
import { didNotLeave, mayLeave } from '@/lib/leaving'
import { apiErrorText } from '@/i18n/apiErrors'
import { hasPlaces, inLocalPlace, listPlaces, openPlace, type Place } from '@/lib/shell'
import { tpl } from '@/i18n/places'

// As it was read last in this window: what is drawn anew has it at once.
let last: Place | undefined

/** The place that can be opened from here; undefined where there is none to show. */
export function useOtherPlace(): Place | undefined {
  const [other, setOther] = useState(last)
  useEffect(() => {
    if (!hasPlaces()) return
    let gone = false
    const read = () =>
      void listPlaces().then((places) => {
        if (gone) return
        last = inLocalPlace()
          ? places.find((p) => p.kind === 'account')
          : places.find((p) => p.kind === 'local' && p.used)
        setOther(last)
      })
    read()
    // A page that was kept while the other place was shown, or stands in a window beside it: someone may have signed in
    // there, or opened the pages of this device.
    document.addEventListener('visibilitychange', read)
    window.addEventListener('focus', read)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', read)
      window.removeEventListener('focus', read)
    }
  }, [])
  return other
}

/** What the account's entry says in this device's pages. */
export const accountLabel = (account: Place): string => (account.used ? account.name || tpl.yourAccount : tpl.signIn)

/** Opens a place, at its sign-in where nobody is signed in. What the page holds is saved first, as before signing out. */
export async function goToPlace(place: Place): Promise<void> {
  if (!(await mayLeave())) return
  const saved = Promise.all([flushAllSaves(), notesSaved()]).catch(() => undefined)
  await Promise.race([saved, new Promise((done) => setTimeout(done, 4000))])
  if (onScreenAlone().length && !(await onceSavesHadTheirTime(() => mayLeave()))) return didNotLeave()
  const path = place.kind === 'account' && !place.used ? '/login' : undefined
  const now = await openPlace(place.id, path)
  if (now !== 'opened') toast.error((now === 'newer' && apiErrorText('newer', {})) || tpl.openFailed)
  // The page may be shown again later, as it was.
  didNotLeave()
}
