import type { ComponentProps, ReactNode } from 'react'
import { Copy } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'

// A button that copies: both its words stand in one cell, so it is as wide after the press as before and its neighbors
// stay where they are. The result is said beside it, for a screen reader.
export function CopyButton({
  copied,
  words,
  children,
  ...props
}: ComponentProps<typeof Button> & { copied: boolean; words: { copy: string; copied: string }; children?: ReactNode }) {
  return (
    <>
      <Button type="button" {...props}>
        <Copy aria-hidden="true" />
        <span className="inline-grid min-w-0 justify-items-center">
          {[words.copy, words.copied].map((word, i) => (
            <span
              key={i}
              data-slot="copy-word"
              className={cn('col-start-1 row-start-1', copied !== (i === 1) && 'invisible')}
            >
              {word}
            </span>
          ))}
        </span>
        {children}
      </Button>
      <span role="status" className="sr-only">
        {copied ? words.copied : ''}
      </span>
    </>
  )
}
