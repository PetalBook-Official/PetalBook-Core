import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { hideKeyboard } from '@/lib/keyboardAway'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

// A keyboard with an arrow down, as at the end of the editor's bar (editor/KeyboardBar).
function KeyboardDown() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="2" y="2.5" width="20" height="13" rx="2" />
      <path d="M6 6.5h.01M10 6.5h.01M14 6.5h.01M18 6.5h.01M8 11.5h8M9 19.5l3 2.5 3-2.5" />
    </svg>
  )
}

// Around a field in which Return makes a new line, so that the keyboard of a touch screen has no key to go away by: in
// the corner of the field, while the keyboard is up (lib/keyboardAway), there is the editor's button for it. In a field
// taller than what is in view it stays above the keyboard. The field keeps `multiLineRoom` free for it on a touch
// screen, so its lines break the same with the button and without.
export const multiLineRoom = 'pointer-coarse:pr-12'

// The button is 4 px from the foot of the field, and in the middle of one that is too low for that: the room under it
// grows as the room over it does, up to those 4 px.
const PLACE =
  'pointer-events-none absolute inset-y-0 right-1 z-10 flex flex-col before:flex-1 after:max-h-1 after:flex-1'

// `over`: the button lies on the text, which keeps no room for it.
export function MultiLine({ className, over, children }: { className?: string; over?: boolean; children: ReactNode }) {
  return (
    <span data-slot="multi-line" className={cn('group/lines relative block w-full min-w-0', className)}>
      {children}
      <span className={PLACE}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-keyboard-away
          aria-label={t.keyboardBar.done}
          // The press leaves the focus in the field: the button would go before it is let go.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={hideKeyboard}
          className={cn(
            over && 'border-border bg-background',
            'invisible sticky bottom-[calc(var(--window-under)+0.25rem)] touch-hit text-muted-foreground opacity-0 transition-[opacity,visibility] duration-fast in-data-[layer]:bottom-1 active:bg-muted motion-reduce:transition-none [html[data-typing]_[data-slot=multi-line]:focus-within_&]:pointer-events-auto [html[data-typing]_[data-slot=multi-line]:focus-within_&]:visible [html[data-typing]_[data-slot=multi-line]:focus-within_&]:opacity-100',
          )}
        >
          <KeyboardDown />
        </Button>
      </span>
    </span>
  )
}
