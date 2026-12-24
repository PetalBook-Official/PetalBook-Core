import { Skeleton } from '@/components/ui/skeleton'

export function RowsSkeleton() {
  return (
    <div className="grid gap-px">
      {['w-56', 'w-72', 'w-44', 'w-64'].map((width) => (
        <div key={width} className="flex min-h-12 items-center gap-2.5">
          <Skeleton className="size-4" />
          <Skeleton className={`h-4 max-w-[70%] ${width}`} />
        </div>
      ))}
    </div>
  )
}
