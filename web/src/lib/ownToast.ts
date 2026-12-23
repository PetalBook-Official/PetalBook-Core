import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { currentPersonId } from './currentPerson'

// The notices of a part of the app about what it sent. An answer may come after another person signed in here: what it
// says is the business of the one who sent it, and is not told to the next.
export function useOwnToast(): Pick<typeof toast, 'success' | 'error'> {
  const [who] = useState(currentPersonId)
  return useMemo(() => {
    const theirs = () => who === null || currentPersonId() === null || currentPersonId() === who
    return {
      success: (...said) => (theirs() ? toast.success(...said) : ''),
      error: (...said) => (theirs() ? toast.error(...said) : ''),
    }
  }, [who])
}
