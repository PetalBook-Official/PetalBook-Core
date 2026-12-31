import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  CircleHelp,
  CopyPlus,
  Ellipsis,
  HardDrive,
  LogOut,
  Mail,
  MessageSquareText,
  Settings,
  ShieldCheck,
} from 'lucide-react'
import { useSession } from '@/api/hooks'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar } from '@/components/people/Avatar'
import { FeedbackDialog, useFeedbackAvailable } from '@/components/feedback/FeedbackDialog'
import { useOpenSettingsFront } from '@/components/settings/useSettings'
import { useConsolePath } from '@/components/admin/useConsolePath'
import { t } from '@/i18n'
import { tnav } from '@/i18n/nav'
import { tpl } from '@/i18n/places'
import { tfb } from '@/i18n/feedback'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { settingsItem } from '@/i18n/menuWords'
import { useContact } from '@/lib/features'
import { useItemsWhileClosed, useWhileClosed } from '@/lib/known'
import { fewLinks } from '@/lib/fewLinks'
import { LinkMenuItems } from '@/components/links/LinkMenuItems'
import { useSiteLinks } from '@/components/links/useSiteLinks'
import { useHelpItems } from '@/components/onboarding/useHelpItems'
import { contactHref } from '@/components/moderation/ContactLink'
import { adminPreload, preloadAdmin, settingsPreload } from '@/lib/preload'
import { useSignOut } from './useSignOut'
import { useCopyEntry } from '@/components/places/CopyPagesRow'
import { goToPlace, useOtherPlace } from '@/components/places/usePlaces'
import { showCopy } from '@/lib/copyRun'

// The site's links that stand in the menu itself; the others are behind one entry.
const LINKS_SHOWN = 5
// Accounts mode only: the person's name, and settings, users (administrators)
// and sign out behind it. The language and theme live in Settings, Preferences.
export function UserMenu() {
  const session = useSession().data
  const navigate = useNavigate()
  const openSettings = useOpenSettingsFront()
  const user = session?.user
  // Nothing comes into the menu while it is open.
  const [open, setOpen] = useState(false)
  const consolePath = useWhileClosed(open, useConsolePath())
  const signOut = useSignOut()
  const pages = useOtherPlace()
  const devicePages = useWhileClosed(open, !!pages) ? pages : undefined
  const copies = useCopyEntry()
  const copyPages = useWhileClosed(open, !!copies) ? copies : null
  const feedback = useWhileClosed(open, useFeedbackAvailable())
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const contact = useWhileClosed(open, contactHref(useContact()))
  const help = useItemsWhileClosed(open, useHelpItems())
  const links = fewLinks(useItemsWhileClosed(open, useSiteLinks('menu')), LINKS_SHOWN)
  if (!user) return null

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(now) => {
          setOpen(now)
          if (now && consolePath) preloadAdmin()
        }}
      >
        <DropdownMenuTrigger
          aria-label={t.fmt.labeled(t.userMenu.label, user.name)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Avatar id={user.id} name={user.name} username={user.username} avatar={user.avatar} size={24} />
          <span className="truncate">{user.name}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="max-w-80 min-w-48">
          <DropdownMenuItem onClick={openSettings} {...settingsPreload}>
            <Settings />
            {settingsItem()}
          </DropdownMenuItem>
          {consolePath && (
            <DropdownMenuItem onClick={() => navigate(consolePath)} {...adminPreload}>
              <ShieldCheck />
              {t.userMenu.admin}
            </DropdownMenuItem>
          )}
          {/* In a new tab: the links and the contact lead out of the app. */}
          <LinkMenuItems links={links.first} />
          {links.rest.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Ellipsis />
                {tnav.moreLinks}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-w-80">
                <LinkMenuItems links={links.rest} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <CircleHelp />
              {to.help.label}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-w-80">
              {help.map(({ key, label, Icon, run }) => (
                <DropdownMenuItem key={key} onClick={run} {...(key === 'admin' ? adminPreload : {})}>
                  <Icon />
                  {label}
                </DropdownMenuItem>
              ))}
              {contact && (
                <DropdownMenuItem render={<a href={contact} target="_blank" rel="noreferrer" />}>
                  <Mail />
                  {tmo.contact.label}
                </DropdownMenuItem>
              )}
              {feedback && (
                <DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
                  <MessageSquareText />
                  {tfb.menu}
                </DropdownMenuItem>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {copyPages && (
            <DropdownMenuItem onClick={() => showCopy(true)}>
              <CopyPlus />
              <span className="min-w-0">
                <span className="block truncate">{copyPages.words}</span>
                {copyPages.note && (
                  <span className="block truncate text-xs text-muted-foreground">{copyPages.note}</span>
                )}
              </span>
            </DropdownMenuItem>
          )}
          {devicePages && (
            <DropdownMenuItem onClick={() => void goToPlace(devicePages)}>
              <HardDrive />
              {tpl.pagesOnDevice}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void signOut()}>
            <LogOut />
            {t.userMenu.signOut}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {(feedback || feedbackOpen) && <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  )
}
