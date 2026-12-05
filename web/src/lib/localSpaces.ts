import type { SessionInfo, SpaceInfo } from '@/api/types'

// The engine that serves several spaces from one data folder (`serve --data`) says so in its session. The person
// then keeps their own spaces: they make, adopt, rename and remove them in the app. `--space` mode and accounts mode
// do not have it.
export const isLocalMulti = (session: SessionInfo | null | undefined): boolean =>
  session?.mode === 'single' && session.local?.multiSpace === true

// Whether the engine made the space's folder, in its own data folder (`<data>/spaces/<id>`), as against a folder the
// person chose. Only the first may be deleted with the space: the engine refuses the other (`external_path`). The
// API gives no flag, only `path`, so this reads the folder's last two names; the engine's refusal is the guard.
export function isEngineManaged(space: Pick<SpaceInfo, 'id' | 'path'>): boolean {
  if (!space.path) return false
  const parts = space.path.split(/[\\/]+/).filter(Boolean)
  return parts.length >= 2 && parts[parts.length - 1] === space.id && parts[parts.length - 2] === 'spaces'
}
