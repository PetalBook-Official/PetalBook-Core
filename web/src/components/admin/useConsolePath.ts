import { useConsoleAccess } from '@/api/admin'
import { adminPath } from '@/lib/urls'
import { useOrgConsole } from './useOrgConsole'

// The administration the person may open from where they are, or null: in an organization they administer, that
// organization's.
export function useConsolePath(): string | null {
  const { open } = useConsoleAccess()
  const org = useOrgConsole()
  return open ? (org ?? adminPath()) : null
}
