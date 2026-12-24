import { Fragment } from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import { cn } from 'cn'

// A button of words is one line at the height of its size. Only words wider than the place it stands in (large text on a
// phone) go onto more lines, and the button grows with them. It does not shrink for a neighbor in its row (shrink-0). A
// group of buttons beside a long text does, if it is let: such a group says shrink-0 itself. Where the words around it stay
// on one line (whitespace-nowrap), so do its own; a cell of a table (data-fit) cuts what is too long, as it always did.
// Its height is a least height (min-h-*), and a page that wants another says min-h-* too: Firefox does not grow a box of a
// fixed height. One that is higher on a touch screen too says it over the size's own 36 px there (min-h-11!). h-fit, not
// h-auto: in a row or a grid that stretches its children, a button keeps its own height.
const WORDS = 'h-fit max-w-full py-0.5 text-center [text-wrap-style:balance] in-[[data-fit]]:max-w-none'

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium transition-[color,background-color,border-color,box-shadow,translate,transform,opacity] duration-press active:duration-0 [-webkit-tap-highlight-color:transparent] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:not-data-busy:opacity-50 data-[busy=beside]:px-7 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_12%)] active:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_20%)] aria-expanded:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_12%)]',
        outline:
          'border-border bg-background hover:bg-muted hover:text-foreground active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_8%)] aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50 dark:active:bg-input/70',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] active:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_10%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
        ghost:
          'hover:bg-muted hover:text-foreground active:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_8%)] aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50 dark:active:bg-muted',
        destructive:
          'bg-destructive/10 text-destructive hover:bg-destructive/20 active:bg-destructive/30 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:active:bg-destructive/40 dark:focus-visible:ring-destructive/40',
        link: 'text-primary underline-offset-4 hover:underline active:opacity-60',
      },
      size: {
        default: `${WORDS} min-h-8 pointer-coarse:min-h-9 touch-hit gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2`,
        xs: `${WORDS} min-h-6 touch-hit gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3`,
        sm: `${WORDS} min-h-7 pointer-coarse:min-h-9 touch-hit gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5`,
        lg: `${WORDS} min-h-9 touch-hit gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2`,
        icon: 'whitespace-nowrap size-8 pointer-coarse:size-9 touch-hit',
        'icon-xs':
          "whitespace-nowrap size-6 touch-hit rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        'icon-sm':
          'whitespace-nowrap size-7 pointer-coarse:size-9 touch-hit rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg',
        'icon-lg': 'whitespace-nowrap size-9 touch-hit',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  render,
  nativeButton,
  busy,
  ...props
}: ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    // The request this button made is running: it takes no other press and keeps its full color, and after a moment a
    // spinner shows beside its words (which the caller changes: "Signing in…"). That needs room: a button as wide as its
    // words is given what the wait is called instead. It keeps its words and its width, the spinner takes their place,
    // and the name is said, not shown.
    busy?: boolean | string
  }) {
  const over = typeof busy === 'string' && busy !== ''
  const waiting = busy && {
    disabled: true,
    'aria-busy': true,
    'data-busy': over ? 'over' : 'beside',
    children: over ? (
      <span className="relative inline-flex min-w-0 items-center justify-center">
        <span className="sr-only">{busy}</span>
        <span
          aria-hidden="true"
          data-slot="button-words"
          className="pb-words-wait inline-flex min-w-0 items-center gap-1.5"
        >
          {props.children}
        </span>
        <span
          aria-hidden="true"
          data-slot="button-spinner"
          className="pb-spinner absolute inset-0 flex items-center justify-center"
        >
          <Loader2 className="animate-spin" />
        </span>
      </span>
    ) : (
      [
        // No width of its own (the negative margin gives back the gap), so the words stay where they are.
        <span
          key="spinner"
          aria-hidden="true"
          data-slot="button-spinner"
          className="pb-spinner relative -mr-1.5 flex h-4 w-0 items-center"
        >
          <Loader2 className="absolute right-1.5 animate-spin" />
        </span>,
        <Fragment key="words">{props.children}</Fragment>,
      ]
    ),
  }
  return (
    <ButtonPrimitive
      render={render}
      nativeButton={nativeButton ?? !render}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      {...waiting}
    />
  )
}

export { Button, buttonVariants }
