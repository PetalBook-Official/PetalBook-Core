import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Link, useLocation } from 'react-router'
import {
  ArrowDownUp,
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  LayoutTemplate,
  Link2,
  Settings,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
  User,
  Users,
} from 'lucide-react'
import type { SectionId } from './sections'
import { RequiredMark } from '@/components/ui/field-mark'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { ChangedMark } from '@/components/admin/settings/Changed'
import { RepositoryIcon } from '@/lib/placeIcons'
import { CARD_EDGE, SECTION_BODY, SETTING_ROW, SETTING_ROW_INLINE, SETTING_ROW_STACKED } from '@/lib/density'
import { Reveal, Rows } from '@/components/ui/motion'
import { t } from '@/i18n'

// The building blocks every settings section is made of, so spacing and rows
// look the same everywhere: a heading, then rows of "name + the control on the
// right", grouped by the room between them and no lines. What explains more than
// the name and the value do stands in a "?" beside the name; a line under the
// name is for what can lose data, touch other people or not be undone, and for
// how things stand now. A section of one field has no heading of its own
// (SettingsField). The Save of a field comes only with a change (SettingsSave).

// The name in the bar over a page (null: the page has no such bar). A section of the same name does not
// say it again under it.
export const PageName = createContext<string | null>(null)

export function SettingsSection({
  title,
  children,
  id,
  description,
  icon,
  help,
  actions,
  count,
  countWords,
}: {
  title: string
  // How many the section lists, beside the heading.
  count?: number
  // The count alone, in words: under a page's own name this takes the heading's place.
  countWords?: string
  children: ReactNode
  id?: string
  description?: ReactNode
  icon?: ReactNode
  // What the heading does not say by itself: in a "?" beside it.
  help?: ReactNode
  // What can be done to the whole section (a "⋯" menu with what removes it), at the end of the heading's line.
  actions?: ReactNode
}) {
  const auto = useId()
  const headingId = id ?? auto
  // With a count, the page's name stands for the heading only where the count has words of its own.
  const said = useContext(PageName) === title && (count === undefined || countWords !== undefined)
  const line = !said || !!help || !!actions || countWords !== undefined
  return (
    <section
      id={said ? headingId : undefined}
      aria-label={said ? title : undefined}
      aria-labelledby={said ? undefined : headingId}
      className={`grid grid-cols-1 gap-3 ${SECTION_BODY}`}
    >
      {(line || description) && (
        <div className={`grid grid-cols-1 ${said && actions ? 'gap-2' : 'gap-0.5'}`}>
          {line && (
            <div className="flex items-center gap-1">
              {said && countWords !== undefined && (
                <p className="min-w-0 text-sm text-muted-foreground tabular-nums">{countWords}</p>
              )}
              {!said && (
                <h3
                  id={headingId}
                  className="flex min-w-0 items-center gap-2 text-sm font-semibold [overflow-wrap:anywhere]"
                >
                  {icon}
                  {title}
                  {count !== undefined && (
                    <span className="font-normal text-muted-foreground tabular-nums">({count})</span>
                  )}
                </h3>
              )}
              {help && (
                // The "?" adds no height to the heading's line. Where the page's name stands for the heading, it is at
                // the end of the line, and its picture ends where the rows' controls do: the button's room round it
                // (8 px; 10 on a touch screen) hangs out.
                <div
                  className={`relative z-10 -my-1.5 shrink-0 pointer-coarse:-my-2 ${said ? `ml-auto ${actions ? '' : '-mr-2 pointer-coarse:-mr-2.5'}` : ''}`}
                >
                  <HelpPopover label={t.settingsUi.about(title)}>{help}</HelpPopover>
                </div>
              )}
              {actions && <div className="ml-auto shrink-0">{actions}</div>}
            </div>
          )}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}
      {/* A column, so that what opens or closes in a section (ui/motion, Reveal) takes its gap with it. */}
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </section>
  )
}

// A sentence in a box where a section would be: why there is nothing to do here.
export function SettingsNote({ children }: { children: ReactNode }) {
  return <p className={`rounded-lg border p-4 text-sm text-muted-foreground ${CARD_EDGE}`}>{children}</p>
}

// Rows are held apart by their own room.
export function SettingsRows({ children }: { children: ReactNode }) {
  return (
    <Rows as="div" className="empty:hidden">
      {children}
    </Rows>
  )
}

// `label` ties the name to the control for a screen reader; the help line is
// described-by the control as well.
// `required` puts the star of a required field after the name; the control itself says aria-required. `changed` marks a
// field the page's draft holds a change of (a bar at its edge and the word "Changed").
export function SettingsRow({
  title,
  help,
  children,
  controlId,
  required,
  changed = false,
  inline = false,
  more,
  headingId,
  helpId: given,
}: {
  title: string
  help?: ReactNode
  children: ReactNode
  controlId?: string
  required?: boolean
  changed?: boolean
  // The control is small (a switch, a badge, one short button): on a touch screen it stays beside the name however
  // narrow the page is. (In large text a button of words would leave the name no room: there it stands below.)
  inline?: boolean
  // What the name and the value do not say by themselves: in a "?" beside the name.
  more?: ReactNode
  // The row is a section of its own (SettingsField): its name is the section's heading.
  headingId?: string
  // The id of the line under the name, for a control that names it as its description.
  helpId?: string
}) {
  const own = useId()
  const helpId = given ?? own
  const Name = headingId ? 'h3' : 'div'
  const named = `text-sm ${headingId ? 'font-semibold [overflow-wrap:anywhere]' : 'font-medium'}`
  return (
    <div
      className={`flex items-center justify-between gap-6 py-3 pointer-coarse:min-h-11 ${SETTING_ROW} ${inline ? `${SETTING_ROW_INLINE} @max-[14rem]:has-[[data-slot=button]]:flex-col @max-[14rem]:has-[[data-slot=button]]:items-stretch @max-[14rem]:has-[[data-slot=button]]:gap-2.5 pointer-fine:@max-xl:flex-col pointer-fine:@max-xl:items-stretch pointer-fine:@max-xl:gap-2.5` : `${SETTING_ROW_STACKED} @max-xl:flex-col @max-xl:items-stretch @max-xl:gap-2.5`} ${changed ? "relative before:absolute before:inset-y-1 before:-left-3 before:w-1 before:rounded-full before:bg-primary before:content-['']" : ''}`}
      data-slot="settings-row"
      data-changed={changed ? '' : undefined}
    >
      <div className="min-w-0 flex-1">
        {/* The mark shares the title's line: under it, the row grew and moved the switch just pressed. */}
        <div className="flex flex-wrap items-center gap-x-2" data-slot="settings-title">
          {controlId ? (
            <Name id={headingId} className={`min-w-0 ${named}`}>
              <label htmlFor={controlId} className="block">
                {title}
                {required && <RequiredMark />}
              </label>
            </Name>
          ) : (
            <Name id={headingId} className={`min-w-0 ${named}`}>
              {title}
              {required && <RequiredMark />}
            </Name>
          )}
          {more && (
            <div className="relative z-10 -my-1.5 -ml-1 shrink-0 pointer-coarse:-my-2">
              <HelpPopover label={t.settingsUi.about(title)}>{more}</HelpPopover>
            </div>
          )}
          {changed && <ChangedMark className="pb-fade" />}
        </div>
        {help && (
          <p id={helpId} className="mt-0.5 text-xs break-words text-muted-foreground">
            {help}
          </p>
        )}
      </div>
      <div
        className={`max-w-full shrink-0 has-[>[data-slot=switch]]:flex ${inline ? 'pointer-fine:@max-xl:w-full' : '@max-xl:w-full'}`}
        aria-describedby={help ? helpId : undefined}
      >
        {children}
      </div>
    </div>
  )
}

// What is said of a row's control under it (who limits it, the way back): 8 px below the control, whose row has 12 px
// under it and 10 on a phone, and further from what comes next.
export function SettingsUnder({ children }: { children: ReactNode }) {
  return (
    <p
      data-slot="settings-under"
      className="-mt-1 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground phone:-mt-0.5"
    >
      {children}
    </p>
  )
}

const ICONS: Record<Exclude<SectionId, 'profile'>, typeof User> = {
  preferences: SlidersHorizontal,
  notifications: Bell,
  security: ShieldCheck,
  tokens: KeyRound,
  connections: Link2,
  organizations: Building2,
  general: Settings,
  types: Shapes,
  templates: LayoutTemplate,
  sync: RepositoryIcon,
  publishing: Globe,
  import: ArrowDownUp,
  members: Users,
  storage: HardDrive,
  about: Info,
}

// The small mark in front of a navigation entry. Profile shows the person's
// initial the way the user menu does, a user icon until the name is known.
export function SectionIcon({ id, name }: { id: SectionId; name?: string }) {
  const initial = name ? Array.from(name)[0]?.toUpperCase() : undefined
  if (id === 'profile' && initial)
    return (
      // The letter is drawn from an attribute so it is not part of the entry's text.
      <span
        aria-hidden="true"
        data-slot="section-icon"
        data-initial={initial}
        className="flex size-4 shrink-0 items-center justify-center rounded-full bg-brand/15 text-[0.625rem] leading-none font-medium text-brand before:content-[attr(data-initial)]"
      />
    )
  const Icon = id === 'profile' ? User : ICONS[id]
  return (
    <Icon
      aria-hidden="true"
      data-slot="section-icon"
      className="size-4 shrink-0 text-muted-foreground"
      strokeWidth={1.75}
    />
  )
}

// A section of one field: the name and the control on one line (the control under the name in a narrow box), with no
// heading over them to say the name again. `children` of the row is the control; `below` is what goes with it (a
// refusal, a button that comes with a change).
export function SettingsField({
  id,
  below,
  ...row
}: Omit<Parameters<typeof SettingsRow>[0], 'headingId' | 'changed' | 'required'> & { id: string; below?: ReactNode }) {
  const said = useContext(PageName) === row.title
  return (
    <section
      id={said ? id : undefined}
      aria-label={said ? row.title : undefined}
      aria-labelledby={said ? undefined : id}
      // The row has its own room above and below: the section takes it back, so it stands as far from the others as
      // one with a heading does.
      className="-my-3 flex min-w-0 flex-col phone:-my-2.5"
    >
      <SettingsRow {...row} headingId={said ? undefined : id} />
      {below}
    </section>
  )
}

// Rows of a settings page that shows what is set now and keeps the rest behind a press: one light grey block, one thing
// per row, no lines between them.
export function SettingsBlock({ children, className = '', ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="settings-block"
      {...props}
      className={`flex min-w-0 flex-col rounded-xl bg-muted/60 py-1 empty:hidden ${className}`}
    >
      {children}
    </div>
  )
}

const LINE_PRESS =
  'flex min-w-0 cursor-pointer items-center justify-end gap-1.5 rounded-lg py-2 text-right outline-none pointer-coarse:min-h-11 after:absolute after:inset-0 after:rounded-xl after:transition-colors after:duration-fast hover:after:bg-foreground/[0.03] keys:focus-visible:after:ring-2 keys:focus-visible:after:ring-ring/50 disabled:cursor-default disabled:hover:after:bg-transparent'

// One row of a block: the name (with its "?"), what is set now in grey, and a chevron where a press does something.
// `panel` is what the press opens under the row (the row stays, and closes it again); `onPress` or `to` leads somewhere
// else. A row with none of them is only read. The whole row is pressed, the "?" apart.
export function SettingsLine({
  title,
  headingId,
  help,
  value,
  wide = 'value',
  address,
  panel,
  onPress,
  to,
  disabled,
  note,
  noteId,
  below,
  buttonProps,
}: {
  title: ReactNode
  // The row is a section of its own: its name is the heading, and an address with this id after "#" opens it.
  headingId?: string
  help?: ReactNode
  value?: ReactNode
  // Which side takes the room: a long value (an address as a setting's value) or a long name (a device, an address in a
  // list).
  wide?: 'value' | 'title'
  // The name is an address: it breaks anywhere, and on the narrowest screen the words beside it give it more room.
  address?: boolean
  panel?: ReactNode
  onPress?: () => void
  to?: string
  disabled?: boolean
  // How things stand, under the row, in view without a press.
  note?: ReactNode
  noteId?: string
  // What needs attention, under the row, in view without a press.
  below?: ReactNode
  buttonProps?: Record<string, unknown>
}) {
  const own = useId()
  const titleId = headingId ?? `${own}name`
  const valueId = `${own}value`
  const { hash, key } = useLocation()
  const addressed = !!headingId && hash === `#${headingId}`
  const [open, setOpen] = useState(addressed)
  const [at, setAt] = useState(key)
  if (at !== key) {
    setAt(key)
    if (addressed) setOpen(true)
  }
  const Wrap = headingId ? 'section' : 'div'
  const Name = headingId ? 'h3' : 'span'
  const label = headingId && typeof title === 'string' && help ? title : undefined
  const pressable = !disabled && (panel !== undefined || !!onPress || !!to)
  const shown = (
    <>
      <span id={valueId} className="min-w-0 [overflow-wrap:anywhere]">
        {value}
      </span>
      {/* Down for what opens here, turned over while it is open; onward only for what leads to a page or a window. */}
      {pressable &&
        (panel !== undefined ? (
          <ChevronDown
            aria-hidden="true"
            className={`size-4 shrink-0 text-muted-foreground/70 transition-transform duration-base ease-move ${open ? 'rotate-180' : ''}`}
          />
        ) : (
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/70" />
        ))}
    </>
  )
  const side = `${wide === 'value' ? 'flex-1' : `max-w-[55%] shrink-0 ${address ? 'max-[22rem]:max-w-[34%]' : ''}`} text-muted-foreground`
  const press = {
    ...buttonProps,
    className: `${LINE_PRESS} ${side}`,
    'aria-labelledby': value === undefined || value === null ? titleId : `${titleId} ${valueId}`,
  }
  return (
    <Wrap aria-labelledby={headingId} className="flex min-w-0 flex-col">
      <div className="relative flex min-h-12 items-stretch gap-3 px-3 text-sm" data-slot="settings-row">
        <div
          data-slot="settings-title"
          className={`flex min-w-0 items-center gap-0.5 py-2 ${wide === 'value' ? 'max-w-[60%] shrink-0' : 'flex-1'}`}
        >
          <Name id={titleId} className={`min-w-0 font-medium ${address ? 'break-all' : '[overflow-wrap:anywhere]'}`}>
            {title}
          </Name>
          {help && (
            <div className="relative z-10 -my-1.5 shrink-0 pointer-coarse:-my-2">
              <HelpPopover label={t.settingsUi.about(label ?? (typeof title === 'string' ? title : ''))}>
                {help}
              </HelpPopover>
            </div>
          )}
        </div>
        {to && !disabled ? (
          <Link to={to} {...press}>
            {shown}
          </Link>
        ) : panel !== undefined || onPress ? (
          <button
            type="button"
            {...press}
            disabled={disabled}
            aria-expanded={panel !== undefined ? open : undefined}
            // The search opens the row it has found (components/find/spot).
            data-spot-opens={panel !== undefined ? '' : undefined}
            onClick={() => {
              if (panel !== undefined) setOpen(!open)
              onPress?.()
            }}
          >
            {shown}
          </button>
        ) : (
          <div className={`flex min-w-0 items-center justify-end gap-1.5 py-2 text-right ${side}`}>
            {shown}
            {/* Words end where those beside a chevron do; a control ends at the edge. */}
            {typeof value === 'string' && <span aria-hidden="true" className="size-4 shrink-0" />}
          </div>
        )}
      </div>
      {note && (
        <p id={noteId} className="-mt-1 px-3 pb-2 text-xs break-words text-muted-foreground">
          {note}
        </p>
      )}
      {below}
      {panel !== undefined && (
        <Reveal open={open}>
          <div className="flex flex-col gap-3 px-3 pt-1 pb-3 text-sm">{panel}</div>
        </Reveal>
      )}
    </Wrap>
  )
}

// The Save of a field or a form. It is there only while something differs from what is kept, under what was typed, so
// that it moves nothing that is typed in; the keyboard reaches it after the fields, and a screen reader hears that there
// is something to save. As it goes, a keyboard that was on it goes back to the field (`back`).
export function SettingsSave({
  dirty,
  back,
  children,
}: {
  dirty: boolean
  back?: () => HTMLElement | null
  children: ReactNode
}) {
  const held = useRef(false)
  useLayoutEffect(() => {
    if (dirty || !held.current) return
    held.current = false
    back?.()?.focus({ preventScroll: true })
  }, [dirty, back])
  return (
    <>
      <Reveal open={dirty}>
        <div
          onFocus={(e) => (held.current = e.target.matches(':focus-visible'))}
          onBlur={(e) => e.relatedTarget && (held.current = false)}
        >
          {children}
        </div>
      </Reveal>
      <p role="status" className="sr-only">
        {dirty ? t.settingsUi.unsaved : ''}
      </p>
    </>
  )
}
