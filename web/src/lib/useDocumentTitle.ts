import { useEffect } from 'react'

// Null leaves the title as it is (an editor in a side peek, beside a listing that has its own).
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (title !== null) document.title = title
  }, [title])
}
