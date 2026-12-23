import { useCallback, useEffect, useRef, useState } from 'react'
import { useActiveSpace, useSpaceId } from '@/api/hooks'
import { useOwnToast } from '@/lib/ownToast'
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
  const toast = useOwnToast()
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => void (gone.current = true)
  }, [])
  const told = useCallback(
    (e: unknown, failed: string) => {
      if (gone.current) toast.error(t.fmt.labeled(failed, e instanceof Error ? e.message : ''))
      return gone.current
    },
    [toast],
  )
  return { gone, told }
}

// What heads a refusal that comes after the form is gone: it names the space, as the render that sent the save had it.
export function useNotSaved(): string {
  const { id, spaces } = useActiveSpace()
  return t.settingsUi.notSaved(spaces.find((s) => s.id === id)?.name ?? '')
}

// The refusal a form of the settings shows in itself: what is set once the form is gone (its space was left, or the
// settings were closed) is said by a toast that names the space. `told` is for a form that keeps more than the words:
// it says a refusal that way and answers true.
export function useRefusal(): [string, (error: string) => void, (e: unknown) => boolean] {
  const [error, setError] = useState('')
  const toast = useOwnToast()
  const { gone, told } = useToldByToast()
  const failed = useNotSaved()
  const say = useCallback(
    (text: string) => {
      if (!gone.current) setError(text)
      else if (text) toast.error(t.fmt.labeled(failed, text))
    },
    [gone, failed, toast],
  )
  const tell = useCallback((e: unknown) => told(e, failed), [told, failed])
  return [error, say, tell]
}
