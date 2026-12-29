// Where no page of the space may leave as a copy (lib/sendOut noCopies), no print of the app gives one either: not the
// system's print key, nor a shell's own print. On paper, and in a PDF, there is only the sentence that says why
// (index.css, `data-no-copies`).

import { useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { noCopiesWords } from '@/lib/sendOut'

// `words`: in place of what is said in a space, for a reader who has only a page and may know nothing of its space.
export function NoCopies({ words }: { words?: string }) {
  useLayoutEffect(() => {
    document.documentElement.dataset.noCopies = ''
    return () => void delete document.documentElement.dataset.noCopies
  }, [])
  return createPortal(<p data-slot="no-copies-print">{words ?? noCopiesWords()}</p>, document.body)
}
