import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { Reveal } from '@/components/ui/motion'
import { tg } from '@/i18n/github'
import { tgd } from '@/i18n/guide'
import { takeFocus } from '@/lib/keepKeyboard'
import { CARD_EDGE } from '@/lib/density'

// The parts of an opened platform line in "Storage & sync" → "Connections" (GitHubLine, ForgeCards).

// What the closed line says of a platform: a problem comes before anything else.
export function platformState(configured: boolean, problem: boolean) {
  if (problem)
    return {
      value: tg.admin.stateProblem,
      valueIcon: <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0 text-warning" />,
    }
  return configured ? { value: tg.admin.stateSet } : { value: tg.admin.stateUnset, muted: true }
}

export function Warning({ role = 'alert', slot, children }: { role?: string; slot?: string; children: ReactNode }) {
  return (
    <p
      role={role}
      data-slot={slot}
      className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs break-words ${CARD_EDGE}`}
    >
      {children}
    </p>
  )
}

// A label, what it is now and what can be done to it: one row, the label above the value where there is no room beside.
export function Fact({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div
      data-slot="fact"
      className={`grid grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 py-1 @md:grid-cols-[8rem_minmax(0,1fr)_auto] ${action ? 'min-h-11' : ''}`}
    >
      <span className="col-start-1 text-xs text-muted-foreground">{label}</span>
      <div className="col-start-1 min-w-0 text-sm [overflow-wrap:anywhere] @md:col-start-2 @md:row-start-1">
        {children}
      </div>
      {action && (
        <div className="col-start-2 row-span-2 row-start-1 justify-self-end @md:col-start-3 @md:row-span-1">
          {action}
        </div>
      )}
    </div>
  )
}

// A saved value with its button "Replace": the field is there only once that is pressed, with the focus in it.
export function ReplaceRow({
  label,
  value,
  empty = false,
  editing,
  onReplace,
  onCancel,
  children,
}: {
  label: string
  value: ReactNode
  // Nothing is saved yet, so there is nothing to replace: the button says "Enter".
  empty?: boolean
  editing: boolean
  onReplace: () => void
  onCancel: () => void
  // The field.
  children: ReactNode
}) {
  const field = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const was = useRef(editing)
  const canceled = useRef(false)
  useEffect(() => {
    if (was.current === editing) return
    was.current = editing
    const el = editing
      ? field.current?.querySelector<HTMLElement>('input, textarea')
      : canceled.current
        ? button.current
        : null
    canceled.current = false
    if (el) takeFocus(el)
  }, [editing])
  return (
    <div>
      <Reveal open={!editing}>
        {!editing && (
          <Fact
            label={label}
            action={
              <Button
                ref={button}
                type="button"
                variant="outline"
                size="sm"
                aria-label={empty ? tg.admin.setOf(label) : tg.admin.replaceOf(label)}
                onClick={onReplace}
              >
                {empty ? tg.admin.set : tg.admin.replace}
              </Button>
            }
          >
            {value}
          </Fact>
        )}
      </Reveal>
      <Reveal open={editing}>
        {editing && (
          // "Cancel" stands at the end of the label's line, where "Replace" was; the keyboard reaches it after the field.
          <div
            ref={field}
            className="relative py-1 [&_[data-slot=label]]:min-h-7 [&_[data-slot=label]]:pr-20 pointer-coarse:[&_[data-slot=label]]:min-h-9"
          >
            {children}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="absolute top-1 right-0"
              onClick={() => {
                canceled.current = true
                onCancel()
              }}
            >
              {tg.admin.cancel}
            </Button>
          </div>
        )}
      </Reveal>
    </div>
  )
}

// An address to enter on the platform, with a button that copies it.
export function Address({ label, help, value, none }: { label: string; help: string; value: string; none: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () =>
    navigator.clipboard.writeText(value).then(
      () => setCopied(true),
      () => toast.error(tgd.copyFailed),
    )
  return (
    <div data-slot="address" className="grid grid-cols-1 gap-1">
      <div className="flex items-center gap-1">
        <span className="min-w-0 text-xs text-muted-foreground">{label}</span>
        <HelpPopover>
          <p>{help}</p>
        </HelpPopover>
      </div>
      {value ? (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <code className="min-w-[12rem] flex-1 font-mono text-xs break-all select-all">{value}</code>
          <CopyButton
            variant="outline"
            size="sm"
            aria-label={tgd.copyOf(label)}
            copied={copied}
            words={{ copy: tgd.copy, copied: tgd.copied }}
            onClick={() => void copy()}
          />
        </div>
      ) : (
        <p className="text-xs">{none}</p>
      )}
    </div>
  )
}

export function LineMenu({
  items,
}: {
  items: { label: string; icon: ReactNode; destructive?: boolean; onSelect: () => void }[]
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={tg.admin.more}
        title={tg.admin.more}
        render={<Button variant="ghost" size="icon-sm" />}
      >
        <MoreHorizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {items.map((i) => (
          <DropdownMenuItem key={i.label} variant={i.destructive ? 'destructive' : 'default'} onClick={i.onSelect}>
            {i.icon}
            {i.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
