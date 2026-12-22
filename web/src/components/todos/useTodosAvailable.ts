import { useSession } from '@/api/hooks'
import { viewAsId } from '@/lib/viewAs'

// Where there are to-dos: a signed-in person of a server with accounts, and not in a view as another person (the to-dos
// are the person's own; docs/api.md, "To-dos").
export function useTodosAvailable(): boolean {
  const s = useSession().data
  return s?.mode === 'accounts' && !!s.user && viewAsId() === null
}
