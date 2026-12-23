import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSpaceId } from '@/api/hooks'
import { t } from '@/i18n'

// State of what is open over the shell (a dialog, a menu), which belongs to the space it was opened in: it names a
// folder or a tag there, and what it sends would go to the space now shown. So it is dropped, for good, as soon as
// another space is shown (another organization or account mounts the app anew). It is null in that very render: what
// was drawn closes as it was, and is not drawn again with the other space's data. Every dialog of the shell is held
// by this. `close` closes only what its render drew, so the end of a request begun before closes nothing opened since.
export function useSpaceState<T>(): [T | null, (value: T) => void, () => void] {
  const space = useSpaceId()
  const [held, setHeld] = useState<{ space: string; value: T } | null>(null)
  // Opened before the list of spaces had said which one is shown ('', useSpaceId): it is of the first that is.
  const same = held !== null && (held.space === space || held.space === '')
  if (held && held.space !== space) setHeld(same ? { space, value: held.value } : null)
  const open = useCallback((value: T) => setHeld({ space, value }), [space])
  const close = useCallback(() => setHeld((now) => (now === held ? null : now)), [held])
  return [same ? held.value : null, open, close]
}

// A dialog says a refusal in itself. One whose space was left is gone (useSpaceState) before the answer may have come:
// what it sends goes through this first, which says it by a toast then and answers true.
export function useToldByToast() {
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => void (gone.current = true)
  }, [])
  const told = useCallback((e: unknown, failed: string) => {
    if (gone.current) toast.error(t.fmt.labeled(failed, e instanceof Error ? e.message : ''))
    return gone.current
  }, [])
  return { gone, told }
}
