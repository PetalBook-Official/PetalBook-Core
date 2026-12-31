import { useId, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import type { SessionUser } from '@/api/types'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { TopBar } from '@/components/layout/TopBar'
import { topBarBack } from '@/components/layout/topBarStyles'
import { Avatar } from '@/components/people/Avatar'
import { DialogTitle } from '@/components/ui/dialog'
import { Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { ROW, ROW_ICON, ROW_LIST, ROW_LIST_OUT, ROW_SECOND } from '@/lib/listRow'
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
const LABEL = 'block truncate text-[0.9375rem]/5'
const Onward = () => <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/70" />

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
                <div key="person" className={ROW_LIST_OUT}>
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
              {groupsOf(rest).map(({ group, sections }) => (
                <Group
                  key={group}
                  title={groupTitle(group) + (group === 'space' && spaceName ? ` · ${spaceName}` : '')}
                >
                  {sections.map((s) => (
                    <li key={s.id} data-listed={s.id}>
                      <Link
                        to={settingsPath(s.id, group === 'space' ? space : undefined)}
                        state={opened}
                        data-section={s.id}
                        {...near(s.id)}
                        className={`${FACE} min-h-11 py-1`}
                      >
                        <span className={ROW_ICON}>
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
                  ))}
                </Group>
              ))}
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
      <h3 id={id} className="mb-1 truncate text-xs/4 font-medium text-muted-foreground">
        {title}
      </h3>
      <Rows className={`${ROW_LIST} ${ROW_LIST_OUT}`}>{children}</Rows>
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
