import { useId, type CSSProperties, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, Book, ChevronDown, ChevronRight, LogOut } from 'lucide-react'
import type { SessionUser } from '@/api/types'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { TopBar } from '@/components/layout/TopBar'
import { topBarBack } from '@/components/layout/topBarStyles'
import { Avatar } from '@/components/people/Avatar'
import { DialogTitle } from '@/components/ui/dialog'
import { Reveal, Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { ROW, ROW_LIST, ROW_SECOND } from '@/lib/listRow'
import type { Under } from '@/lib/scrolledUnder'
import { lang, t } from '@/i18n'
import { languageName } from '@/i18n/languages'
import { ProblemDot } from './ProblemDot'
import { SectionIcon } from './SettingsParts'
import { groupsOf, groupTitle, settingsPath, type SectionDef, type SectionId } from './sections'
import type { SettingsState } from './useSettings'

// What goes under the bar fades into its ground, as under the bar of a page.
const underSettings: Under = (bar) => ({
  box: bar.parentElement?.querySelector(':scope > [data-slot="settings-scroll"]'),
  window: false,
})

const TITLE = 'truncate text-sm font-medium outline-none'

// The bar of the list and of a page: the way back, which looks as it does everywhere, and the name, nothing else. `named`: it names the dialog (the list
// under an open page does not).
export function SettingsBar({ title, named = true, onBack }: { title: string; named?: boolean; onBack: () => void }) {
  return (
    <TopBar variant="panel" under={underSettings}>
      <button
        type="button"
        data-slot="settings-back"
        onClick={onBack}
        aria-label={t.settingsUi.back}
        className={topBarBack}
      >
        <ArrowLeft aria-hidden="true" className="size-6 pointer-coarse:size-5" />
      </button>
      {named ? (
        <DialogTitle data-slot="settings-name" tabIndex={-1} className={TITLE}>
          {title}
        </DialogTitle>
      ) : (
        <p className={TITLE}>{title}</p>
      )}
    </TopBar>
  )
}

const FACE = `${ROW} w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-marked:bg-muted`
// A block of rows on a quiet ground.
const BLOCK = 'rounded-2xl bg-muted/60 p-1.5 dark:bg-muted/40'
// The icon of a row, on a ground of its own hue.
const TILE =
  'flex size-9 shrink-0 items-center justify-center rounded-[0.625rem] bg-[oklch(0.62_0.15_var(--h)/0.14)] text-[oklch(0.5_0.14_var(--h))] dark:text-[oklch(0.8_0.11_var(--h))] [&_svg]:size-[1.125rem] [&_svg]:text-current'
const HUES: Partial<Record<SectionId, number>> = {
  preferences: 255,
  notifications: 25,
  security: 150,
  tokens: 310,
  connections: 200,
  organizations: 285,
  general: 235,
  types: 55,
  templates: 180,
  members: 200,
  sync: 350,
  publishing: 150,
  import: 80,
  storage: 55,
  about: 255,
}
const hue = (id: SectionId) => ({ '--h': HUES[id] ?? 255 }) as CSSProperties
const ROW_FACE = `${FACE} min-h-12 gap-3 rounded-xl py-1`
const LABEL = 'block truncate text-[0.9375rem]/5'
const Onward = () => <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/50" />

export interface SpaceFold {
  open: boolean
  turn: () => void
}

// The settings in a window narrower than 768 px: every page is a row, and opens over the list. The list stays under it,
// so it is where it was when the page goes.
export function SettingsList({
  ref,
  under,
  ready,
  listed,
  user,
  space,
  spaceName,
  state,
  onBack,
  near,
  fold,
  onSignOut,
  search,
  found,
}: {
  ref: Ref<HTMLDivElement>
  // A page lies over it.
  under: boolean
  ready: boolean
  listed: readonly SectionDef[]
  user: SessionUser | null | undefined
  space: string
  spaceName?: string
  state: SettingsState
  onBack: () => void
  // What an entry is given, to read its section as it is pointed at.
  near: (id: SectionId) => object
  // The sections of the space are one row that opens in its place.
  fold?: SpaceFold
  // Ends the session: the last row.
  onSignOut?: () => void
  // The search field, over the list; `found` stands in the list's place while something is searched for.
  search?: ReactNode
  found?: ReactNode
}) {
  const person = user && listed.some((s) => s.id === 'profile') ? user : null
  const rest = person ? listed.filter((s) => s.id !== 'profile') : listed
  const opened: SettingsState = { ...state, list: true, steps: (state.steps ?? 0) + 1 }
  return (
    <div
      ref={ref}
      data-slot="settings-list"
      inert={under}
      className="absolute inset-0 isolate flex flex-col bg-background"
    >
      <SettingsBar title={t.settingsUi.title} named={!under} onBack={onBack} />
      <div
        data-slot="settings-scroll"
        data-pane-scroll=""
        data-under-bar=""
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {search && <div className="mx-auto w-full max-w-2xl px-4 pt-3">{search}</div>}
        {found && <div className={NARROW_COLUMN}>{found}</div>}
        {ready ? (
          <nav aria-label={t.settingsUi.nav} className={`${NARROW_COLUMN} ${found ? 'hidden' : ''}`}>
            <Rows as="div" className="flex flex-col gap-6">
              {person && (
                <div key="person" className={BLOCK}>
                  <Link
                    to={settingsPath('profile')}
                    state={opened}
                    data-section="profile"
                    {...near('profile')}
                    aria-label={t.fmt.labeled(
                      t.settingsUi.sections.profile,
                      [person.name, person.email || person.username].join(' '),
                    )}
                    className={`${FACE} py-3`}
                  >
                    <Avatar
                      id={person.id}
                      name={person.name}
                      username={person.username}
                      avatar={person.avatar}
                      size={40}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={`${LABEL} font-medium`}>{person.name}</span>
                      <span className={`block ${ROW_SECOND}`}>{person.email || person.username}</span>
                    </span>
                    <Onward />
                  </Link>
                </div>
              )}
              {groupsOf(rest).map(({ group, sections }) => {
                const rows = sections.map((s) => (
                  <li key={s.id} data-listed={s.id}>
                    <Link
                      to={settingsPath(s.id, group === 'space' ? space : undefined)}
                      state={opened}
                      data-section={s.id}
                      {...near(s.id)}
                      className={ROW_FACE}
                    >
                      <span className={TILE} style={hue(s.id)}>
                        <SectionIcon id={s.id} />
                      </span>
                      <span className={`${LABEL} min-w-0 flex-1`}>{t.settingsUi.sections[s.id]}</span>
                      {s.id === 'general' && <ProblemDot />}
                      {s.id === 'preferences' && (
                        <span className="shrink-0 text-xs/4 text-muted-foreground">{languageName(lang)}</span>
                      )}
                      <Onward />
                    </Link>
                  </li>
                ))
                return group === 'space' && fold ? (
                  <div key={group} role="group" aria-label={groupTitle(group)} className={BLOCK}>
                    <button
                      type="button"
                      data-slot="space-fold"
                      aria-expanded={fold.open}
                      onClick={fold.turn}
                      className={`${ROW_FACE} cursor-pointer`}
                    >
                      <span className={TILE} style={hue('general')}>
                        <Book aria-hidden="true" />
                      </span>
                      <span className={`${LABEL} flex-1`}>{t.remote.spaceSettings}</span>
                      {!fold.open && <ProblemDot />}
                      {spaceName && (
                        <span className="max-w-[45%] min-w-0 shrink truncate text-xs/4 text-muted-foreground">
                          {spaceName}
                        </span>
                      )}
                      <ChevronDown
                        aria-hidden="true"
                        className={`size-4 shrink-0 text-muted-foreground/50 transition-transform duration-base ease-move ${fold.open ? 'rotate-180' : ''}`}
                      />
                    </button>
                    <Reveal open={fold.open}>
                      <Rows className={`${ROW_LIST} mt-1 rounded-xl bg-background`}>{rows}</Rows>
                    </Reveal>
                  </div>
                ) : (
                  <Group
                    key={group}
                    title={groupTitle(group) + (group === 'space' && spaceName ? ` · ${spaceName}` : '')}
                  >
                    {rows}
                  </Group>
                )
              })}
              {onSignOut && (
                <div key="sign-out" className={BLOCK}>
                  <button
                    type="button"
                    data-slot="sign-out"
                    onClick={onSignOut}
                    className={`${ROW_FACE} cursor-pointer`}
                  >
                    <span className={`${TILE} bg-muted text-muted-foreground`}>
                      <LogOut aria-hidden="true" />
                    </span>
                    <span className={`${LABEL} flex-1`}>{t.userMenu.signOut}</span>
                  </button>
                </div>
              )}
            </Rows>
          </nav>
        ) : (
          <div className={`${NARROW_COLUMN} flex flex-col gap-px`}>
            {Array.from({ length: 8 }, (_, i) => (
              <Pending key={i} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section role="group" aria-labelledby={id}>
      <h3 id={id} className="mb-2 truncate px-3.5 text-xs/4 font-medium text-muted-foreground">
        {title}
      </h3>
      <Rows className={`${ROW_LIST} ${BLOCK}`}>{children}</Rows>
    </section>
  )
}

// The room of a row.
const Pending = () => (
  <div className="flex min-h-11 items-center gap-2.5 px-2">
    <Skeleton className="mx-1 size-4 shrink-0" />
    <Skeleton className="h-3.5 w-24" />
  </div>
)
