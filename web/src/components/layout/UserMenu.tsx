import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { BookOpen, LogOut, Mail, MessageSquareText, Settings, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { applySession, useSession } from '@/api/hooks'
import { useConsoleAccess } from '@/api/admin'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar } from '@/components/people/Avatar'
import { FeedbackDialog, useFeedbackAvailable } from '@/components/feedback/FeedbackDialog'
import { useOpenSettings } from '@/components/settings/useSettings'
import { flushAllSaves } from '@/editor/saveController'
import { syncedPrefs } from '@/lib/syncedPrefs'
import { adminPath } from '@/lib/urls'
import { useOrgConsole } from '@/components/admin/useOrgConsole'
import { t } from '@/i18n'
import { tfb } from '@/i18n/feedback'
import { tmo } from '@/i18n/moderation'
import { useContact } from '@/lib/features'
import { rulesHref } from '@/lib/rulesHref'
import { contactHref } from '@/components/moderation/ContactLink'
import { settingsPreload } from '@/lib/preload'
import { useTenant } from './TenantProvider'

// Accounts mode only: the person's name, and settings, users (administrators)
// and sign out behind it. The language and theme live in Settings, Preferences.
export function UserMenu() {
  const session = useSession().data
  const qc = useQueryClient()
  const navigate = useNavigate()
  const openSettings = useOpenSettings()
  const user = session?.user
  const consoleOpen = useConsoleAccess().open
  // In an organization the person administers, the console is that organization's.
  const orgConsole = useOrgConsole()
  const feedback = useFeedbackAvailable()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const contact = contactHref(useContact())
  const { places, current } = useTenant()
  const slug = places.find((p) => p.id === current)?.slug
  if (!user) return null

  const signOut = async () => {
    // What is typed goes to the server first, if it will take it within a few
    // seconds; the browser's own draft keeps whatever does not make it.
    await Promise.race([flushAllSaves(), new Promise((r) => setTimeout(r, 4000))]).catch(() => undefined)
    // What was set since the last batch goes to the person's file before the session ends.
    await Promise.race([syncedPrefs()?.flush(), new Promise((r) => setTimeout(r, 2000))]).catch(() => undefined)
    let idp: string | null
    try {
      idp = await api.logout()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.auth.failed)
      return
    }
    void syncedPrefs()?.reset()
    applySession(qc, null)
    // A SAML identity provider's own logout comes next, and sends the browser back to the sign-in page.
    if (idp) return window.location.assign(idp)
    navigate('/login', { replace: true })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t.fmt.labeled(t.userMenu.label, user.name)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Avatar id={user.id} name={user.name} username={user.username} avatar={user.avatar} size={24} />
          <span className="truncate">{user.name}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="min-w-48">
          <DropdownMenuItem
            onClick={() => openSettings(session?.mode === 'accounts' ? 'profile' : 'preferences')}
            {...settingsPreload}
          >
            <Settings />
            {t.userMenu.settings}
          </DropdownMenuItem>
          {consoleOpen && (
            <DropdownMenuItem onClick={() => navigate(orgConsole ?? adminPath())}>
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
          <DropdownMenuItem render={<a href={rulesHref(slug)} target="_blank" rel="noreferrer" />}>
            <BookOpen />
            {tmo.rules.title}
          </DropdownMenuItem>
          {contact && (
            <DropdownMenuItem render={<a href={contact} target="_blank" rel="noreferrer" />}>
              <Mail />
              {tmo.contact.label}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void signOut()}>
            <LogOut />
            {t.userMenu.signOut}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {feedback && <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  )
}
