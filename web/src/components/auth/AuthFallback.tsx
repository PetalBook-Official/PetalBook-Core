import { useLayoutEffect, useState } from 'react'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { Waiting } from '@/components/ui/arrive'
import { Skeleton } from '@/components/ui/skeleton'

// When the wait that is on now began: one page's wait goes on into the next (the code of a page, then what it reads),
// and the bars do not start over.
let began = 0
let last = 0
let live = 0

// The bars of a form that is on its way. They show only after a moment: most of the time the form is there first.
export function AuthBars() {
  const [late] = useState(() => {
    const now = performance.now()
    if (live === 0 && now - last > 200) began = now
    return Math.round(began + 150 - now)
  })
  useLayoutEffect(() => {
    live++
    return () => {
      live--
      last = performance.now()
    }
  }, [])
  return (
    <div data-carry="waiting" aria-busy="true" className="grid w-full gap-5">
      <div className="pb-late grid gap-5" style={{ ['--pb-late' as string]: `${late}ms` }}>
        {/* The card's own steps bring in what takes their place (motion.tsx, Steps). */}
        <Waiting.Provider value>
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="mx-auto h-4 w-1/2" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </Waiting.Provider>
      </div>
    </div>
  )
}

// What stands in for a page without a session while its code or its first answers are read: the same frame, with the
// mark in its place, so the page fills in rather than taking the place of something else.
export function AuthFallback() {
  return (
    <AuthLayout title="" waiting>
      <AuthBars />
    </AuthLayout>
  )
}
