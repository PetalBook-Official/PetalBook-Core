import type { ComponentProps, ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { Button } from '@/components/ui/button'
import { touchDense } from '@/lib/touch'
import { cn } from '@/lib/utils'
import type { ToolItem } from './editTools'
import { keepFocus } from './keepFocus'
import { withShortcut } from './shortcuts'

// A button of the bar above a phone's keyboard, or of one of its sheets.
export function BarButton({
  editor,
  label,
  active,
  expanded,
  disabled,
  className,
  onClick,
  children,
  ...rest
}: {
  editor: Editor
  label: string
  active?: boolean
  expanded?: boolean
  disabled?: boolean
  className?: string
  onClick?: () => void
  children: ReactNode
} & Omit<ComponentProps<typeof Button>, 'onClick' | 'className' | 'disabled' | 'children'>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      disabled={disabled}
      // A press on the bar does not take the focus from the text: the keyboard stays up.
      {...keepFocus(editor)}
      onClick={onClick}
      className={cn(
        // (A finger has no hover: the press itself has to show.)
        'size-11 shrink-0 transition-all active:scale-90 active:bg-muted',
        active || expanded ? 'bg-muted text-foreground' : 'text-muted-foreground',
        className,
      )}
      {...rest}
    >
      {children}
    </Button>
  )
}

// "Mod-k" as ARIA writes it.
const keysOf = (shortcut: string) =>
  shortcut
    .replace('Mod', 'Control')
    .split('-')
    .map((k) => (k.length === 1 ? k.toUpperCase() : k))
    .join('+')

// The button of a tool, in the format bar at the top of the page or in the row above a phone's keyboard.
export function ToolButton({ editor, item, swiped }: { editor: Editor; item: ToolItem; swiped?: boolean }) {
  const { id, label, hint, shortcut, active, disabled, icon, run } = item
  if (swiped)
    return (
      <BarButton editor={editor} label={label} active={active} disabled={disabled} onClick={run} data-tool={id}>
        {icon}
      </BarButton>
    )
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      data-tool={id}
      title={shortcut ? withShortcut(label, shortcut) : (hint ?? label)}
      aria-label={label}
      aria-keyshortcuts={shortcut && keysOf(shortcut)}
      aria-pressed={active}
      disabled={disabled}
      // Keep the text selection and focus in the editor while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cn(touchDense, 'size-8', active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
    >
      {icon}
    </Button>
  )
}
