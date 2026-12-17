import { useEffect } from 'react'

// The title a page last asked for, and how many surfaces drawn over a page (the settings dialog) are open. While one
// is, the page behind stays mounted and may still change its title (a space renamed in settings): that is kept here
// and shown when the surface closes, instead of overwriting the surface's own title.
let pageTitle: string | null = null
let overlays = 0

// Null leaves the title as it is (an editor in a side peek, beside a listing that has its own).
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (title === null) return
    pageTitle = title
    if (overlays === 0) document.title = title
  }, [title])
}

// The title of a surface drawn over a page. It shows while the surface is open; on closing, the title the page
// behind last asked for comes back (or the one from before the surface opened, if the page asked for none).
export function useOverlayDocumentTitle(title: string) {
  useEffect(() => {
    const before = document.title
    overlays++
    return () => {
      overlays--
      if (overlays === 0) document.title = pageTitle ?? before
    }
  }, [])
  useEffect(() => {
    document.title = title
  }, [title])
}
