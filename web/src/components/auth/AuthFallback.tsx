import { AuthLayout } from '@/components/auth/AuthLayout'
import { usePlaceholder, Waiting } from '@/components/ui/arrive'
import { Skeleton } from '@/components/ui/skeleton'

// The bars of a form that is on its way. They show only after a moment, which is not started over from one page's wait
// to the next: most of the time the form is there first.
export function AuthBars() {
  const place = usePlaceholder(true)
  return (
    <div data-carry="waiting" aria-busy="true" className="grid w-full gap-5">
      <div className="grid gap-5" {...place}>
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
