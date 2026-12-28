import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { followPicture } from '@/lib/brokenPicture'

/**
 * For an <img> alone in its place (a cover), which has `src` for its address and its key: it is watched as the pictures
 * of a page's text are (lib/brokenPicture). `failed`: it cannot be shown. The <img> stays all the same, hidden, as it may
 * come yet. `asking`: it failed, and why is being found out.
 */
export function useWatchedPicture(src: string): {
  ref: RefObject<HTMLImageElement | null>
  failed: boolean
  asking: boolean
} {
  const ref = useRef<HTMLImageElement>(null)
  const [state, setState] = useState<{ of: string; is: 'asking' | 'failed' | null }>({ of: src, is: null })
  // Before the browser can say that the file failed.
  useLayoutEffect(() => {
    const is = (now: 'asking' | 'failed' | null) => () => setState({ of: src, is: now })
    return followPicture(ref.current!, {
      asking: () => setState((was) => (was.of === src && was.is === 'failed' ? was : { of: src, is: 'asking' })),
      say: is('failed'),
      trying: () => {},
      over: is(null),
    }).stop
  }, [src])
  const now = state.of === src ? state.is : null
  return { ref, failed: now === 'failed', asking: now === 'asking' }
}
