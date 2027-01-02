import { useId, useState, type ReactNode, useEffect } from 'react'
import { Navigate } from 'react-router'
import {
  Book,
  Check,
  Ellipsis,
  Layers,
  LogOut,
  Mail,
  MessageSquareText,
  MoreHorizontal,
  Plus,
  Settings,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import { syncOf, useActiveSpace, useByLinkOnly, useSession } from '@/api/hooks'
import { useConsolePath } from '@/components/admin/useConsolePath'
import { ErrorState } from '@/components/common'
import { UpdateCard } from '@/components/update/UpdateCard'
import { FeedbackDialog, useFeedbackAvailable } from '@/components/feedback/FeedbackDialog'
import { NARROW_COLUMN } from '@/components/layout/frames'
import { MeRow } from '@/components/layout/MeRow'
import { HiddenTitle, useNamedBelow } from '@/components/layout/PhoneTitle'
import { ModeControl } from '@/components/layout/ModeControl'
import { SyncIndicator } from '@/components/layout/SyncIndicator'
import { useTenant } from '@/components/layout/TenantProvider'
import { asksSomething, Locked, Mark } from '@/components/layout/TenantSwitcher'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { useSignOut } from '@/components/layout/useSignOut'
import { useSpaceActions } from '@/components/layout/useSpaceActions'
import { contactHref } from '@/components/moderation/ContactLink'
import { LinkIcon } from '@/components/links/LinkIcon'
import { useSiteLinks } from '@/components/links/useSiteLinks'
import { useHelpItems } from '@/components/onboarding/useHelpItems'
import { Avatar } from '@/components/people/Avatar'
import { CopyPagesRow } from '@/components/places/CopyPagesRow'
import { DeviceGroup, DevicePagesRow } from '@/components/places/PlaceRows'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { useOpenSettings } from '@/components/settings/useSettings'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { usePlaceholder, Waiting } from '@/components/ui/arrive'
import { Button } from '@/components/ui/button'
import { Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { exitViewAs } from '@/components/viewas/Banner'
import { useIsMobile } from '@/hooks/use-mobile'
import { useContact, useContactToCome } from '@/lib/features'
import { isOn, useItemsWhileClosed, useOrgPlace, usePresence } from '@/lib/known'
import { keepSpaceRows, lastSpaceRows } from '@/lib/spaceRows'
import { useSpaceRights } from '@/lib/spaceRights'
import { ROW_LIST, ROW_LIST_OUT, ROW_MARK, ROW_ONE } from '@/lib/listRow'
import { navLabel } from '@/lib/navEntries'
import { adminPreload, preloadAdminWhenIdle, settingsPreload } from '@/lib/preload'
import { fewLinks } from '@/lib/fewLinks'
import { inLocalPlace } from '@/lib/shell'
import { switcherSpaces } from '@/lib/spaceList'
import { ALL_SPACES_PATH, spaceUrls } from '@/lib/urls'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { viewAsId } from '@/lib/viewAs'
import { t } from '@/i18n'
import { tfb } from '@/i18n/feedback'
import { tmo } from '@/i18n/moderation'
import { tnav } from '@/i18n/nav'
import { to } from '@/i18n/onboard'
import { onButton } from '@/i18n/menuWords'

// Beside the space in use: the first of the switcher's, and the page of all of them has the rest.
const OTHERS_SHOWN = 5
// The site's links before the entry that shows all of them.
const LINKS_SHOWN = 5

function Group({ title, children }: { title?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={title ? id : undefined}>
      {title && (
        <h2 id={id} className="mb-1 text-xs/4 font-medium text-muted-foreground">
          {title}
        </h2>
      )}
      <Rows as="div" className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
        {children}
      </Rows>
    </section>
  )
}

// The last entry of a phone's bar (layout/BottomBar): the person, the organizations and spaces, and what a wider page has
// at the foot of its sidebar. Wider than a phone there is that sidebar, and no such page.
export default function MePage() {
  const mobile = useIsMobile()
  return mobile ? <Me /> : <Navigate to="/" replace />
}

function Me() {
  const session = useSession().data
  const user = session?.mode === 'accounts' ? session.user : null
  const viewing = viewAsId() !== null
  const { space, rights } = useSpaceRights()
  const linked = useByLinkOnly()
  const openSettings = useOpenSettings()
  const consolePath = useConsolePath()
  // The row is a finger's press away, with no hover before it: the code is read while the page rests.
  const offered = !!user && !!consolePath
  useEffect(() => (offered ? preloadAdminWhenIdle() : undefined), [offered])
  const help = useHelpItems()
  // Whether "Import" is there waits for the list of spaces; until then it keeps the room it had the last time.
  const listed = useActiveSpace().spaces.length > 0
  // (The import route is not open to who has a space by its link alone.)
  const importable = space && isOn(rights.write) && !linked ? space : null
  const importComes = isOn(usePresence('me.import', listed ? !!importable : undefined, useOrgPlace())) && !listed
  const feedback = useFeedbackAvailable()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const signOut = useSignOut()
  const contact = contactHref(useContact())
  // The room of a row whose address is not in yet, where there was one the last time.
  const contactComes = useContactToCome()
  const links = useSiteLinks('menu', 'sidebar')
  const [allLinks, setAllLinks] = useState(false)
  const { first, rest } = fewLinks(links, allLinks ? Infinity : LINKS_SHOWN)
  const title = navLabel('me')
  const named = useNamedBelow()
  useDocumentTitle(`${title} · ${t.appName}`)
  return (
    <>
      {named ? (
        <HiddenTitle>{title}</HiddenTitle>
      ) : (
        <TopBar>
          <BarTitle icon={PAGE_ICONS.me}>{title}</BarTitle>
        </TopBar>
      )}
      <div className={`${NARROW_COLUMN} flex flex-col gap-6`} data-slot="me-page">
        <UpdateCard />
        {inLocalPlace() && <DeviceGroup />}
        {user && (
          <Group>
            <MeRow
              mark={<Avatar id={user.id} name={user.name} username={user.username} avatar={user.avatar} size={32} />}
              label={user.name}
              note={user.email || user.username}
              strong
              onClick={() => openSettings('profile')}
              {...settingsPreload}
            />
          </Group>
        )}
        <Organizations />
        <Spaces />
        <Group>
          <MeRow Icon={Settings} label={t.userMenu.settings} onClick={() => openSettings()} {...settingsPreload} />
          {(importable || importComes) && (
            <MeRow
              Icon={Upload}
              label={onButton(t.nav.import)}
              to={importable ? spaceUrls(importable).import() : undefined}
            />
          )}
          {!inLocalPlace() && <DevicePagesRow />}
          <CopyPagesRow />
          {user && consolePath && (
            <MeRow Icon={ShieldCheck} label={t.userMenu.admin} to={consolePath} {...adminPreload} />
          )}
        </Group>
        <Group title={help.length > 0 || user ? to.help.label : undefined}>
          {user &&
            first.map(({ key, link, label, href }) => (
              <MeRow
                key={`link-${key}`}
                mark={<LinkIcon link={link} className={ROW_MARK} />}
                label={label}
                href={href}
              />
            ))}
          {user && rest.length > 0 && (
            <MeRow key="links" Icon={Ellipsis} label={tnav.allLinks(links.length)} onClick={() => setAllLinks(true)} />
          )}
          {help.map(({ key, label, Icon, run }) => (
            <MeRow key={key} Icon={Icon} label={label} onClick={run} />
          ))}
          {user && contact && <MeRow Icon={Mail} label={tmo.contact.label} href={contact} />}
          {user && contactComes && <MeRow Icon={Mail} label={tmo.contact.label} />}
          {feedback && (
            <MeRow Icon={MessageSquareText} label={onButton(tfb.menu)} onClick={() => setFeedbackOpen(true)} />
          )}
        </Group>
        <Group title={tnav.appearance}>
          <div className="px-2">
            <ModeControl />
          </div>
        </Group>
        {user && (
          <Group>
            {viewing ? (
              <MeRow Icon={LogOut} label={t.viewAs.exitView} onClick={() => void exitViewAs(user.id)} />
            ) : (
              <MeRow Icon={LogOut} label={t.userMenu.signOut} onClick={() => void signOut()} />
            )}
          </Group>
        )}
      </div>
      {(feedback || feedbackOpen) && <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  )
}

// The personal home and the organizations, once the person has more than the first.
function Organizations() {
  const { current, places, switchTo } = useTenant()
  if (places.length < 2) return null
  return (
    <div className="pb-fade">
      <Group title={t.tenantSwitcher.sectionTitle}>
        {places.map((p) => (
          <MeRow
            key={p.id}
            mark={<Mark place={p} />}
            label={p.name}
            current={p.id === current}
            onClick={() => p.id !== current && switchTo(p.id)}
            end={
              <>
                {p.home && <span className="shrink-0 text-xs text-muted-foreground">{t.tenantSwitcher.homeNote}</span>}
                {asksSomething(p) && <Locked />}
                {p.id === current && <Here />}
              </>
            }
          />
        ))}
      </Group>
    </div>
  )
}

const Here = () => <Check aria-hidden="true" className="size-4 shrink-0 text-brand" />

// A row of a space while the list is on its way.
function SpaceWaiting() {
  return (
    <div aria-busy="true" className={`flex items-center gap-2.5 px-2 ${ROW_ONE}`} {...usePlaceholder()}>
      <Waiting.Provider value>
        <Skeleton className="size-6" />
        <Skeleton className="h-4 w-32" />
      </Waiting.Provider>
    </div>
  )
}

function Spaces() {
  const { id, spaces, resolving, failed } = useActiveSpace()
  const { actions, dialogs } = useSpaceActions()
  const current = spaces.find((s) => s.id === id)
  // Those of the switcher: the pinned and the last visited first, then the others.
  const ranked = [...new Set([...switcherSpaces(spaces, id), ...spaces])].filter((s) => s.id !== id)
  const make = actions.find((a) => a.key === 'new')
  const [open, setOpen] = useState(false)
  const own = useItemsWhileClosed(
    open,
    actions.filter((a) => a.key !== 'new'),
  )
  // The rows the list draws; the next time it keeps their room while it is read.
  const who = useSession().data?.user?.id ?? ''
  const place = useOrgPlace()
  const drawn =
    spaces.length === 0
      ? 0
      : (current ? 1 : 0) + Math.min(ranked.length, OTHERS_SHOWN) + (spaces.length > 1 ? 1 : 0) + (make ? 1 : 0)
  useEffect(() => {
    if (drawn > 0) keepSpaceRows(who, place, drawn)
  }, [who, place, drawn])
  // No list, so not known to be none: the section says that it waits, or why it could not be read.
  if (spaces.length === 0 && (resolving || failed))
    return (
      <Group title={t.spaces.section}>
        {failed ? (
          <ErrorState error={failed.error} message={failed.message} onRetry={failed.retry} />
        ) : (
          Array.from({ length: lastSpaceRows(who, place) }, (_, i) => <SpaceWaiting key={i} />)
        )}
      </Group>
    )
  if (spaces.length === 0 && !make) return null
  return (
    <div className="pb-fade">
      <Group title={t.spaces.section}>
        {current && (
          <div className="flex min-w-0 items-center gap-1">
            <div className="min-w-0 flex-1">
              <MeRow
                Icon={Book}
                mark={current.icon ? <SpaceMark icon={current.icon} className={ROW_MARK} /> : undefined}
                label={current.name}
                current
                to={spaceUrls(current.id).home()}
                end={<Here />}
              />
            </div>
            <SyncIndicator space={current.id} sync={syncOf(current)} />
            {own.length > 0 && (
              <DropdownMenu open={open} onOpenChange={setOpen}>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t.fmt.labeled(t.spaces.current, current.name)}
                      className="relative shrink-0 text-muted-foreground"
                    />
                  }
                >
                  <MoreHorizontal />
                  <ProblemDot className="absolute top-1.5 right-1.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  {own.map(({ key, label, disabled, checked, run }) =>
                    checked === undefined ? (
                      <DropdownMenuItem key={key} disabled={disabled} onClick={run}>
                        {label}
                        {key === 'settings' && <ProblemDot className="ml-auto" />}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuCheckboxItem
                        key={key}
                        checked={checked}
                        disabled={disabled}
                        closeOnClick
                        onClick={run}
                      >
                        {label}
                      </DropdownMenuCheckboxItem>
                    ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
        {ranked.slice(0, OTHERS_SHOWN).map((s) => (
          <MeRow
            key={s.id}
            Icon={Book}
            mark={s.icon ? <SpaceMark icon={s.icon} className={ROW_MARK} /> : undefined}
            label={s.name}
            to={spaceUrls(s.id).home()}
            end={
              s.disabled || s.personal ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {s.disabled ? t.spaces.disabledMark : t.spaces.personal}
                </span>
              ) : undefined
            }
          />
        ))}
        {spaces.length > 1 && <MeRow Icon={Layers} label={t.spaces.allSpaces} to={ALL_SPACES_PATH} />}
        {make && <MeRow Icon={Plus} label={onButton(make.label)} onClick={make.run} />}
        {dialogs}
      </Group>
    </div>
  )
}
