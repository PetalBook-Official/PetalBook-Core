import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { connection } from '@/api/exchange'
import { useSession } from '@/api/hooks'
import { todoKeys } from '@/api/todos'
import { draftSent } from '@/editor/draftSent'
import { onUnsent, setDevice, unsentCount, unsentToSend, watchUnsent } from '@/editor/unsentTexts'
import { copyMoved, copyRenewed } from '@/api/hooks'
import { deviceCopies, watchCopies } from '@/lib/deviceCopies'
import { ttd } from '@/i18n/todos'
import { onTodos, unsentTodos, watchTodos } from '@/lib/keptTodos'
import { saysUnsent, setUnsent } from '@/lib/shell'
import { appClients } from '@/lib/tenantClient'
import { viewAsId } from '@/lib/viewAs'

// While somebody is signed in: which of their texts on this device the server does not have (the marks in the lists),
// and the sending of those by itself. In an app that keeps spaces on the device also those of the engine, and whom each
// space is asked of (lib/deviceCopies). Draws nothing.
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
          stop = startSending(owner, (space, page) => draftSent(qc, user, space, page))
        })
        // Not read now: at the next occasion.
        .catch(() => undefined)
        .finally(() => void (reading = false))
    }
    const kept = () => {
      const { copies, changes } = deviceCopies.get()
      setDevice(
        new Map(
          copies.map((c) => {
            const items = changes.get(c.space)?.items ?? []
            return [c.space, { items, unnamed: Math.max(0, c.unsent - items.length) }]
          }),
        ),
      )
    }
    const off = [
      watchUnsent(owner),
      onUnsent(begin),
      connection.onBack(begin),
      deviceCopies.subscribe(kept),
      user
        ? watchTodos(user, {
            changed: () =>
              new Set([qc, ...appClients()]).forEach((c) => void c.invalidateQueries({ queryKey: todoKeys.all })),
            refused: (name, e) => toast.error(ttd.refused(name, e.message)),
          })
        : () => undefined,
      user ? watchCopies(user, { moved: copyMoved, renewed: copyRenewed }) : () => undefined,
    ]
    begin()
    // An app is told how many, as it asks before it takes them away.
    if (saysUnsent()) {
      let said = -1
      const say = () => {
        const count = unsentCount() + unsentTodos()
        if (count !== said) setUnsent((said = count))
      }
      off.push(onUnsent(say), onTodos(say))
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
