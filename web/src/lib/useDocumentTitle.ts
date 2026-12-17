import { useEffect } from 'react'

// Null leaves the title as it is (an editor in a side peek, beside a listing that has its own).
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (title !== null) document.title = title
  }, [title])
}

// A surface drawn over a page (the settings dialog) puts the title back on closing: the page behind stays mounted and
// does not write its own again. Called before the surface's own useDocumentTitle, so it takes the page's title first.
export function useRestoreDocumentTitle() {
  useEffect(() => {
    const before = document.title
    return () => {
      document.title = before
    }
  }, [])
}
