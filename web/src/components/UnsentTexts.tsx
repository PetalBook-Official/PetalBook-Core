import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { connection } from '@/api/exchange'
import { invalidateDraftLabels, useSession } from '@/api/hooks'
import { onUnsent, unsentCount, unsentToSend, watchUnsent } from '@/editor/unsentTexts'
import { clientOfTenant } from '@/lib/tenantClient'
import { currentTenantId } from '@/lib/currentTenant'
import { noteWrote, wroteKey } from '@/lib/homePrefs'
import { saysUnsent, setUnsent } from '@/lib/shell'
import { viewAsId } from '@/lib/viewAs'

// While somebody is signed in: which of their texts on this device the server does not have (the marks in the lists),
// and the sending of those by itself. Draws nothing.
export function UnsentTexts() {
  const qc = useQueryClient()
  const session = useSession().data
  const user = session?.user?.id
  const owner = user ?? (session?.mode === 'single' ? 'local' : undefined)
  // A session that is held reaches nothing yet.
  const ready = !!owner && !session?.hold && !session?.restricted && session?.client !== 'signin'
  useEffect(() => {
    if (!ready || viewAsId() !== null) return
    let stop: (() => void) | undefined
    let reading = false
    let over = false
    // The code of it is read once there is something to send: whoever has typed here has most of it already.
    const begin = () => {
      if (stop || reading || over || connection.state() === 'away' || unsentToSend().length === 0) return
      reading = true
      void import('@/editor/draftSender')
        .then(({ startSending }) => {
          if (over) return
          stop = startSending(owner, (space, page) => {
            noteWrote(wroteKey(user, space), page)
            // The lists name a page by its draft.
            const tenant = currentTenantId()
            void invalidateDraftLabels((tenant && clientOfTenant(tenant)) || qc, space)
          })
        })
        // Not read now: at the next occasion.
        .catch(() => undefined)
        .finally(() => void (reading = false))
    }
    const off = [watchUnsent(owner), onUnsent(begin), connection.onBack(begin)]
    begin()
    // An app is told how many, as it asks before it takes them away.
    if (saysUnsent()) {
      let said = -1
      const say = () => {
        const count = unsentCount()
        if (count !== said) setUnsent((said = count))
      }
      off.push(onUnsent(say))
      say()
    }
    return () => {
      over = true
      off.forEach((fn) => fn())
      stop?.()
    }
  }, [ready, owner, user, qc])
  return null
}
