import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'
import type { Editor } from '@tiptap/core'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { touchDense } from '@/lib/touch'
import { cn } from '@/lib/utils'
import { LEAVES, WORDS, type ToolId, type ToolItem } from './editTools'
import { keepFocus, menuProps } from './keepFocus'
import { withShortcut } from './shortcuts'
import { fitTools } from './toolbarFit'
import { onButton } from '@/i18n/menuWords'
import { whenSized } from '@/lib/sized'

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
        'size-11 shrink-0 transition-[background-color,color,scale] duration-fast active:scale-90 active:bg-muted',
        active || expanded ? 'bg-muted text-foreground' : 'text-muted-foreground',
        className,
      )}
      {...rest}
    >
      {children}
    </Button>
  )
}

// A button above the keyboard on a touch screen: the box of the format bar at the top, with a clear border for boxes
// that touch (bars.css).
// (The rows cut what overflows them, so a box laid around a smaller button, as `touch-hit` does, would be cut.)
export const touchPlace =
  "pointer-coarse:size-(--bar-tool) pointer-coarse:border-(length:--bar-inset-touching) pointer-coarse:[&_svg:not([class*='size-'])]:size-5"

// "Mod-k" as ARIA writes it.
const keysOf = (shortcut: string) =>
  shortcut
    .replace('Mod', 'Control')
    .split('-')
    .map((k) => (k.length === 1 ? k.toUpperCase() : k))
    .join('+')

// The button of a tool: in the format bar at the top of the page, or above the keyboard, in the row that is swiped or
// the one that holds what fits.
export function ToolButton({
  editor,
  item,
  keyboard,
  word,
  away = false,
}: {
  editor: Editor
  item: ToolItem
  keyboard?: 'swiped' | 'fitted'
  // What it says beside its icon.
  word?: string
  // Its bar is out of sight: a menu of it does not stay open.
  away?: boolean
}) {
  const { id, hint, shortcut, active, disabled, icon, run, opened, choices } = item
  const [open, setOpen] = useState(false)
  if (away && open) setOpen(false)
  const label = onButton(item.label)
  const opens = opened === undefined ? {} : ({ 'aria-haspopup': 'dialog', 'aria-expanded': opened } as const)
  // With more than one way the button opens a menu of them; its press is the menu's.
  const press = choices ? undefined : run
  // (Above a keyboard the menu leaves the focus in the text, so the keyboard stays up.)
  const menu = choices && menuProps(editor, !!keyboard)
  const withMenu = (button: ReactElement) =>
    menu ? (
      <DropdownMenu {...menu.root} open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger render={button} disabled={disabled} />
        <DropdownMenuContent data-editor-menu="" {...menu.content} align="start" className="min-w-40">
          {choices.map((c) => (
            <DropdownMenuItem key={c.id} data-choice={c.id} onClick={c.run} className="pr-8">
              {c.icon}
              <span className="whitespace-nowrap">{c.short}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : (
      button
    )
  if (keyboard)
    return withMenu(
      <BarButton
        editor={editor}
        // (Said here too, so that the menu's own handlers are joined with these and do not take their place.)
        {...(menu ? keepFocus(editor) : {})}
        label={label}
        active={active}
        disabled={disabled}
        onClick={press}
        data-tool={id}
        data-words={word ? '' : undefined}
        {...opens}
        className={cn(
          keyboard === 'fitted' && 'w-10',
          touchPlace,
          word &&
            'w-auto gap-1.5 px-2.25 text-[0.8125rem] font-normal pointer-coarse:w-auto pointer-coarse:min-w-(--bar-tool)',
        )}
      >
        {icon}
        {word && <span>{word}</span>}
      </BarButton>,
    )
  return withMenu(
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      data-tool={id}
      data-words={word ? '' : undefined}
      title={shortcut ? withShortcut(label, shortcut) : (hint ?? label)}
      aria-label={label}
      aria-keyshortcuts={shortcut && keysOf(shortcut)}
      aria-pressed={active}
      disabled={disabled}
      {...opens}
      // Keep the text selection and focus in the editor while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={press}
      className={cn(
        touchDense,
        'size-8',
        word && 'w-auto gap-1.5 px-2.25 text-[0.8125rem] font-normal pointer-coarse:w-auto',
        active ? 'bg-muted text-foreground' : 'text-muted-foreground',
      )}
    >
      {icon}
      {word && <span>{word}</span>}
    </Button>,
  )
}

// (A bar that wants no lines gives `--sep`: the groups keep their distance.)
export const Sep = () => <span className="mx-1 h-4 w-px shrink-0 bg-(--sep,var(--border))" aria-hidden />

// What a divider with the gaps on both sides of it takes, and the gap, where they cannot be measured.
const BETWEEN = 13
const GAP = 2

// The tools as drawn, read from the page.
interface Sizes {
  size: Record<string, number>
  worded: Record<string, number>
  between: number
  // Between two tools of a group, which grows with the size of the text.
  gap: number
  end: number
}
type Groups = readonly (readonly ToolId[])[]

// What the row has for its tools: less its own padding, which is more in the capsule of a touch screen.
function innerWidth(row: HTMLElement): number {
  const { paddingLeft, paddingRight } = getComputedStyle(row)
  return Math.max(0, row.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0))
}

// How much of `groups` the row holds, which its own width says (not the window's: beside the source in split view it
// is half as wide). The tools are measured once, in a hidden pass before the first paint (ToolRow), and again only when
// the size of the buttons can have changed: another kind of pointer, fonts that arrived, a row of another height (the
// size of the text). A new width only compares numbers, and draws again when a tool comes or goes. A row that cannot be
// measured (hidden, a test environment) has everything.
// With `from`, only a row that wide or wider is fitted (`roomy`); `pad` is room the row does not give its tools.
export function useToolFit(groups: Groups, { from = 0, pad = 0 }: { from?: number; pad?: number } = {}) {
  const row = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const [sizes, setSizes] = useState<Sizes | 'none' | null>(null)
  const [stale, setStale] = useState(true)
  const [roomy, setRoomy] = useState(from === 0)
  // Before the first paint, so that the row is not seen as the other one first.
  useLayoutEffect(() => {
    if (from > 0 && row.current) setRoomy(innerWidth(row.current) >= from)
  }, [from])
  // What has gone and what is worded, each joined; null while there is nothing to go by.
  const [key, setKey] = useState<string | null>(null)
  const latest = useRef({ groups, sizes, width: 0, height: 0 })

  const recompute = () => {
    const { groups: rows, sizes: known, width } = latest.current
    if (!known || known === 'none' || width <= 0) return
    const { gone, worded } = fitTools(rows, {
      ...known,
      leaves: LEAVES,
      words: WORDS,
      available: width - pad,
    })
    // The same answer: React keeps the state and does not render again.
    setKey(`${gone.join()}|${worded.join()}`)
  }

  useLayoutEffect(() => {
    // (A row that is not fitted has no measuring pass; it is measured when it first is.)
    if (!stale || !roomy) return
    const pass = measure.current
    const found: Sizes = { size: {}, worded: {}, between: BETWEEN, gap: GAP, end: 0 }
    let total = 0
    for (const el of pass?.querySelectorAll<HTMLElement>('[data-tool]') ?? []) {
      ;(el.hasAttribute('data-words') ? found.worded : found.size)[el.dataset.tool!] = el.offsetWidth
      total += el.offsetWidth
    }
    // (No gap at all is an answer too.)
    const read = parseFloat(pass ? getComputedStyle(pass).columnGap : '')
    const gap = Number.isNaN(read) ? GAP : read
    found.gap = gap
    const sep = pass?.querySelector<HTMLElement>('[data-sep]')
    if (sep && sep.offsetWidth > 0) found.between = sep.offsetWidth + 2 * gap
    const end = pass?.querySelector<HTMLElement>('[data-end]')
    found.end = (end?.offsetWidth ?? 0) + gap
    if (row.current) latest.current.width = innerWidth(row.current)
    // Measuring is reading the page after it was drawn, which can only be said in an effect: the result is
    // what the same render pass then draws (before paint).
    /* eslint-disable react-hooks/set-state-in-effect */
    setSizes(total > 0 ? found : 'none')
    setStale(false)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [stale, roomy])

  const names = groups.map((g) => g.join()).join(';')
  useLayoutEffect(() => {
    latest.current.groups = groups
    latest.current.sizes = sizes
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (sizes === 'none') setKey(null)
    else recompute()
    // (The groups count by what they name, not by which array says it.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes, names])

  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    return whenSized(el, (entries) => {
      const box = entries?.at(-1)?.contentRect
      const width = Math.floor(box?.width ?? innerWidth(el))
      const height = Math.round(box?.height ?? 0)
      const was = latest.current.height
      latest.current.width = width
      if (from > 0) setRoomy(width >= from)
      if (height > 0) latest.current.height = height
      // Buttons of another size, or a row that was hidden when it was measured and has a width now.
      if ((height > 0 && was > 0 && height !== was) || (width > 0 && latest.current.sizes === 'none')) setStale(true)
      else recompute()
    })
    // (`from` is a constant of the bar that asks.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const again = () => setStale(true)
    const query = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null
    query?.addEventListener?.('change', again)
    document.fonts?.addEventListener?.('loadingdone', again)
    return () => {
      query?.removeEventListener?.('change', again)
      document.fonts?.removeEventListener?.('loadingdone', again)
    }
  }, [])

  const [gone, worded] = (key ?? '|').split('|').map((ids) => new Set(ids.split(',')))
  const fit = {
    stale,
    // Nothing is drawn before the first pass has measured.
    measured: sizes !== null,
    groups,
    roomy,
    shown: (id: ToolId) => !gone.has(id),
    worded: (id: ToolId) => worded.has(id),
  }
  return [row, measure, fit] as const
}

// The tools of a row that fit it, with the pass that measures them. Those that come and go move (Rows): the new ones
// fade in, the gone ones fade out, the rest slide to their places.
export function ToolRow({
  fit,
  measure,
  draw,
  end,
  className,
}: {
  className?: string
  fit: ReturnType<typeof useToolFit>[2]
  measure: RefObject<HTMLDivElement | null>
  draw: (id: ToolId, how: { word: boolean; measure: boolean }) => ReactNode
  // What stands at the end of the row, drawn for its width.
  end: ReactNode
}) {
  const shown = fit.groups.map((ids, i) => ({ i, ids: ids.filter(fit.shown) })).filter((g) => g.ids.length > 0)
  return (
    <>
      {fit.stale && (
        <div
          ref={measure}
          aria-hidden
          inert
          // (With the row's own classes: the gap between its tools is read from here.)
          className={cn('pointer-events-none invisible fixed top-0 left-0 flex items-center gap-0.5', className)}
        >
          {fit.groups.flat().map((id) => (
            <Fragment key={id}>{draw(id, { word: false, measure: true })}</Fragment>
          ))}
          {(WORDS.flat() as ToolId[])
            .filter((id) => fit.groups.some((g) => g.includes(id)))
            .map((id) => (
              <Fragment key={`${id}:words`}>{draw(id, { word: true, measure: true })}</Fragment>
            ))}
          <span data-sep className="flex shrink-0">
            <Sep />
          </span>
          <span data-end className="flex shrink-0">
            {end}
          </span>
        </div>
      )}
      {/* What does not fit even after every tool that may has left is clipped here, never what is at the end. */}
      <Rows
        as="div"
        data-slot="bar-clip"
        className={cn('flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden', className)}
      >
        {fit.measured &&
          shown.flatMap((g, n) => [
            ...(n > 0 ? [<Sep key={`sep:${g.i}`} />] : []),
            ...g.ids.map((id) => <Fragment key={id}>{draw(id, { word: fit.worded(id), measure: false })}</Fragment>),
          ])}
      </Rows>
    </>
  )
}
