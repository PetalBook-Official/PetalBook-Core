import { Rows } from '@/components/ui/motion'
import { createContext, useContext, useId, type ReactNode } from 'react'
import {
  ArrowDownUp,
  Ban,
  Bell,
  Building2,
  Globe,
  HardDrive,
  House,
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

// The building blocks every settings section is made of, so spacing and rows
// look the same everywhere: a heading with a rule under it, then rows of
// "name + one line of help + the control on the right".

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
}: {
  title: string
  children: ReactNode
  id?: string
  description?: ReactNode
  icon?: ReactNode
  // What is too long for the line under the heading: in a "?" beside it.
  help?: ReactNode
  // What can be done to the whole section (a "⋯" menu with what removes it), at the end of the heading's line.
  actions?: ReactNode
}) {
  const auto = useId()
  const headingId = id ?? auto
  const said = useContext(PageName) === title
  const line = !said || !!help || !!actions
  return (
    <section
      id={said ? headingId : undefined}
      aria-label={said ? title : undefined}
      aria-labelledby={said ? undefined : headingId}
      className={`grid grid-cols-1 gap-3 ${SECTION_BODY}`}
    >
      {(line || description) && (
        <div className={`grid grid-cols-1 ${said && actions ? 'gap-2' : 'gap-0.5'} ${said ? '' : 'border-b pb-2'}`}>
          {line && (
            <div className="flex items-center justify-between gap-2">
              {!said && (
                <h3
                  id={headingId}
                  className="flex min-w-0 items-center gap-2 text-sm font-semibold [overflow-wrap:anywhere]"
                >
                  {icon}
                  {title}
                </h3>
              )}
              {help && (
                // The "?" adds no height to the heading's line, and at its end the picture ends where the rows'
                // controls do: the button's room round it (8 px; 10 on a touch screen) hangs out.
                <div
                  className={`-my-1.5 shrink-0 pointer-coarse:-my-2 ${said || actions ? '' : '-mr-2 pointer-coarse:-mr-2.5'}`}
                >
                  <HelpPopover>{help}</HelpPopover>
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

// Rows are divided by a hairline; a section's own form sits below its heading
// without that.
// `plain`: the rows stand apart by their spacing alone.
export function SettingsRows({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  return (
    <Rows as="div" className={plain ? 'empty:hidden' : 'divide-y divide-border/60 empty:hidden'}>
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
}: {
  title: string
  help?: string
  children: ReactNode
  controlId?: string
  required?: boolean
  changed?: boolean
  // The control is small (a switch, a badge, one short button): on a touch screen it stays beside the name however
  // narrow the page is. (In large text a button of words would leave the name no room: there it stands below.)
  inline?: boolean
}) {
  const helpId = useId()
  return (
    <div
      className={`flex items-center justify-between gap-6 py-3 ${SETTING_ROW} ${inline ? `${SETTING_ROW_INLINE} @max-[14rem]:has-[[data-slot=button]]:flex-col @max-[14rem]:has-[[data-slot=button]]:items-stretch @max-[14rem]:has-[[data-slot=button]]:gap-2.5 pointer-fine:@max-xl:flex-col pointer-fine:@max-xl:items-stretch pointer-fine:@max-xl:gap-2.5` : `${SETTING_ROW_STACKED} @max-xl:flex-col @max-xl:items-stretch @max-xl:gap-2.5`} ${changed ? "relative before:absolute before:inset-y-1 before:-left-3 before:w-1 before:rounded-full before:bg-primary before:content-['']" : ''}`}
      data-slot="settings-row"
      data-changed={changed ? '' : undefined}
    >
      <div className="min-w-0 flex-1">
        {/* The mark shares the title's line: under it, the row grew and moved the switch just pressed. */}
        <div className="flex flex-wrap items-center gap-x-2" data-slot="settings-title">
          {controlId ? (
            <label htmlFor={controlId} className="block min-w-0 text-sm font-medium">
              {title}
              {required && <RequiredMark />}
            </label>
          ) : (
            <div className="min-w-0 text-sm font-medium">
              {title}
              {required && <RequiredMark />}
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
  blocked: Ban,
  tokens: KeyRound,
  connections: Link2,
  organizations: Building2,
  groups: Users,
  general: Settings,
  types: Shapes,
  templates: LayoutTemplate,
  home: House,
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
