import type { ComponentProps, ReactNode } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SteadyLabel } from '@/components/ui/steady-label'

// A button that copies: it is as wide after the press as before, and its neighbors stay where they are. The result is
// said beside it, for a screen reader.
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
        <SteadyLabel label={copied ? words.copied : words.copy} also={[words.copy, words.copied]} />
        {children}
      </Button>
      <span role="status" className="sr-only">
        {copied ? words.copied : ''}
      </span>
    </>
  )
}
