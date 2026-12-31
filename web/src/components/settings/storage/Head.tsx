import type { ReactNode } from 'react'
import { Swap } from '@/components/ui/motion'

// The head of a part of Storage: the ring, and what it says. By the width of the column (the page is its container): one
// under the other in the middle, or the ring at the left and the rest over the whole width beside it, so that nothing is
// left empty whether there is one kind or all of them.
export function Head({
  ring,
  says,
  tone = 'text-muted-foreground',
  under,
  children,
}: {
  ring: ReactNode
  // One sentence on the whole.
  says: string
  tone?: string
  // What belongs to the sentence: a bar, a line.
  under?: ReactNode
  // The kinds.
  children?: ReactNode
}) {
  return (
    <div
      data-slot="storage-head"
      className="flex flex-col items-center gap-3 @lg:flex-row @lg:items-start @lg:gap-8 @2xl:gap-10"
    >
      {ring}
      <div className="flex w-full min-w-0 flex-1 flex-col gap-5 @lg:self-center">
        <div className="flex flex-col items-center gap-2 text-center @lg:items-stretch @lg:text-left">
          <p data-slot="storage-says" className={`text-sm text-balance ${tone}`}>
            <Swap on={says}>{says}</Swap>
          </p>
          {under}
        </div>
        {children}
      </div>
    </div>
  )
}

// The number in the middle of a ring, with its unit under it.
export function Total({ text, over }: { text: string; over?: string }) {
  const [number, unit] = text.split(' ')
  return (
    <div data-slot="storage-total" className="flex flex-col items-center">
      {over && <span className="text-xs text-muted-foreground">{over}</span>}
      <span className="text-3xl/8 font-semibold tabular-nums">
        <Swap on={number}>{number}</Swap>
      </span>
      <span className="text-sm text-muted-foreground">{unit}</span>
    </div>
  )
}
