import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { actingPersonId } from './currentPerson'

// The notices of a part of the app about what it sent. An answer may come after another person signed in here: what it
// says is the business of the one who sent it, and is not told to the next. Whose it is, and whose the page is when the
// answer comes, as for the request itself (actingPersonId): while nobody is known here the page may still show a person.
export function useOwnToast(): Pick<typeof toast, 'success' | 'error'> {
  const [who] = useState(actingPersonId)
  return useMemo(() => {
    const theirs = () => who === null || actingPersonId() === null || actingPersonId() === who
    return {
      success: (...said) => (theirs() ? toast.success(...said) : ''),
      error: (...said) => (theirs() ? toast.error(...said) : ''),
    }
  }, [who])
}
