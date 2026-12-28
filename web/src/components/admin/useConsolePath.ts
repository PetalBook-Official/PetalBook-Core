import { useConsoleAccess } from '@/api/admin'
import { isOn, useOrgPlace, usePresence, type Known } from '@/lib/known'
import { adminPath } from '@/lib/urls'
import { useOrgConsole } from './useOrgConsole'

// Whether the way to the administration is shown: by the last answer until the server's is in. The administration itself
// goes by the server's alone (AdminGate).
export function useConsoleOffered(): Known {
  const { open, pending, retry } = useConsoleAccess()
  return usePresence('console', pending || retry ? undefined : open, useOrgPlace())
}

// The administration the person may open from where they are, or null: in an organization they administer, that
// organization's.
export function useConsolePath(): string | null {
  const offered = isOn(useConsoleOffered())
  const org = useOrgConsole()
  return offered ? (org ?? adminPath()) : null
}
