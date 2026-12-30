import { useState } from 'react'
import { useNavigate } from 'react-router'
import { BookOpen, CopyPlus, HardDrive, LogOut, Mail, MessageSquareText, Settings, ShieldCheck } from 'lucide-react'
import { useSession } from '@/api/hooks'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar } from '@/components/people/Avatar'
import { FeedbackDialog, useFeedbackAvailable } from '@/components/feedback/FeedbackDialog'
import { useOpenSettingsFront } from '@/components/settings/useSettings'
import { useConsolePath } from '@/components/admin/useConsolePath'
import { t } from '@/i18n'
import { tpl } from '@/i18n/places'
import { tfb } from '@/i18n/feedback'
import { tmo } from '@/i18n/moderation'
import { settingsItem } from '@/i18n/menuWords'
import { useContact, useRulesUrl } from '@/lib/features'
import { useWhileClosed } from '@/lib/known'
import { rulesHref } from '@/lib/rulesHref'
import { contactHref } from '@/components/moderation/ContactLink'
import { adminPreload, preloadAdmin, settingsPreload } from '@/lib/preload'
import { useTenant } from './TenantProvider'
import { useSignOut } from './useSignOut'
import { useCopyEntry } from '@/components/places/CopyPagesRow'
import { goToPlace, useOtherPlace } from '@/components/places/usePlaces'
import { showCopy } from '@/lib/copyRun'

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
  const { places, current } = useTenant()
  const slug = places.find((p) => p.id === current)?.slug
  const rules = useWhileClosed(open, rulesHref(slug, useRulesUrl()))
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
        <DropdownMenuContent align="start" side="top" className="min-w-48">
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
          {feedback && (
            <DropdownMenuItem onClick={() => setFeedbackOpen(true)}>
              <MessageSquareText />
              {tfb.menu}
            </DropdownMenuItem>
          )}
          {/* In a new tab: both lead out of the app. */}
          <DropdownMenuItem render={<a href={rules} target="_blank" rel="noreferrer" />}>
            <BookOpen />
            {tmo.rules.title}
          </DropdownMenuItem>
          {contact && (
            <DropdownMenuItem render={<a href={contact} target="_blank" rel="noreferrer" />}>
              <Mail />
              {tmo.contact.label}
            </DropdownMenuItem>
          )}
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
