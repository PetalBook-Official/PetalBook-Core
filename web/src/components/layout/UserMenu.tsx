import { useState } from 'react'
import { useNavigate } from 'react-router'
import { LogOut, MessageSquareText, Settings, ShieldCheck } from 'lucide-react'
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
import { useOpenSettings } from '@/components/settings/useSettings'
import { useConsolePath } from '@/components/admin/useConsolePath'
import { t } from '@/i18n'
import { tfb } from '@/i18n/feedback'
import { settingsPreload } from '@/lib/preload'
import { useSignOut } from './useSignOut'

// Accounts mode only: the person's name, and settings, users (administrators)
// and sign out behind it. The language and theme live in Settings, Preferences.
export function UserMenu() {
  const session = useSession().data
  const navigate = useNavigate()
  const openSettings = useOpenSettings()
  const user = session?.user
  const consolePath = useConsolePath()
  const signOut = useSignOut()
  const feedback = useFeedbackAvailable()
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  if (!user) return null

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
          {consolePath && (
            <DropdownMenuItem onClick={() => navigate(consolePath)}>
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
