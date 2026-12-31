import { AuthLayout } from '@/components/auth/AuthLayout'
import { usePlaceholder, Waiting } from '@/components/ui/arrive'
import { Skeleton } from '@/components/ui/skeleton'

// The bars of a form that is on its way. They show only after a moment, which is not started over from one page's wait
// to the next: most of the time the form is there first. `whole` is for a page not there yet: as high as the usual
// sign-in card (a field and its button, the line, two other ways in), so the mark does not climb when it comes.
export function AuthBars({ whole }: { whole?: boolean }) {
  const place = usePlaceholder(true)
  return (
    <div data-carry="waiting" aria-busy="true" className="grid w-full gap-5">
      <div className="grid gap-5" {...place}>
        {/* The card's own steps bring in what takes their place (motion.tsx, Steps). */}
        <Waiting.Provider value>
          {whole && <Skeleton className="h-4 w-1/3" />}
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="mx-auto h-4 w-1/2" />
          <Skeleton className="h-11 w-full rounded-lg" />
          {whole && (
            <>
              <Skeleton className="h-11 w-full rounded-lg" />
              <Skeleton className="mx-auto h-4 w-2/3" />
            </>
          )}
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
      <AuthBars whole />
    </AuthLayout>
  )
}
