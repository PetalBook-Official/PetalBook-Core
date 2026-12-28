import { useEffect, useRef, useState } from 'react'
import { connection } from '@/api/exchange'
import { keptPicture } from '@/lib/brokenPicture'
import { cannotReach, mayBeHere, noteOpened } from '@/lib/openedFiles'

/**
 * What an <img> alone in its place (a cover) shows for the address `src`: that address, or while the server cannot be
 * reached the picture as it was shown here before. `failed`: neither can be shown. The pictures of a page's text have
 * lib/brokenPicture.
 */
export function useKeptPicture(src: string): {
  src: string
  failed: boolean
  onLoad: () => void
  onError: () => void
} {
  const [state, setState] = useState<{ of: string; kept?: string; failed?: true }>({ of: src })
  const now = state.of === src ? state : { of: src }
  const loaded = useRef('')
  // Shows the kept one; where there is none it stays as it is, or has failed.
  const standIn = async (orFails: boolean, still: () => boolean) => {
    const kept = await keptPicture(src)
    if (!still()) return void (kept && URL.revokeObjectURL(kept))
    if (kept) setState({ of: src, kept })
    else if (orFails) setState({ of: src, failed: true })
  }
  const live = useRef('')
  useEffect(() => {
    live.current = src
    return () => void (live.current = '')
  }, [src])
  useEffect(() => {
    const follow = () => {
      if (connection.state() === 'good') setState((s) => (s.of === src && s.kept ? { of: src } : s))
      else if (cannotReach() && loaded.current !== src && mayBeHere(src))
        void standIn(false, () => live.current === src && loaded.current !== src)
    }
    follow()
    return connection.subscribe(follow)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `standIn` goes by `src` alone
  }, [src])
  // (The one before is shown until the next has loaded.)
  useEffect(() => {
    const url = now.kept
    return url ? () => URL.revokeObjectURL(url) : undefined
  }, [now.kept])
  return {
    src: now.kept ?? src,
    failed: now.failed === true,
    onLoad: () => {
      loaded.current = src
      if (!now.kept) noteOpened(src)
    },
    onError: () => {
      loaded.current = ''
      if (now.kept || !mayBeHere(src)) setState({ of: src, failed: true })
      else void standIn(true, () => live.current === src)
    },
  }
}
