import { cn } from 'cn'

// The buttons over a listing that open something (Filter, New view): one height, border and look, darker in the frame
// they are pressed in, and as long as what they open is there.
export const listTool = (...more: string[]) =>
  cn(
    'inline-flex h-8 pointer-coarse:h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border text-sm outline-none pb-press hover:bg-muted active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_8%)] aria-expanded:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
    ...more,
  )
// The size and the stroke of what is drawn in them.
export const LIST_TOOL_ICON = { className: 'size-4', strokeWidth: 1.75, 'aria-hidden': true } as const
