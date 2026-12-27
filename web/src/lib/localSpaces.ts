import type { SessionInfo, SpaceInfo } from '@/api/types'

// The engine that serves several spaces from one data folder (`serve --data`) says so in its session. The person
// then keeps their own spaces: they make, adopt, rename and remove them in the app. `--space` mode and accounts mode
// do not have it.
export const isLocalMulti = (session: SessionInfo | null | undefined): boolean =>
  session?.mode === 'single' && session.local?.multiSpace === true

// Whether a space can be an existing folder of the person's, with a path worth showing (not on a phone).
export const hasFolders = (session: SessionInfo | null | undefined): boolean =>
  isLocalMulti(session) && session?.local?.folders === true

// Whether the engine made the space's folder, in its own data folder, as against a folder the person chose. Only the
// first may be deleted with the space: the engine says so (`managed`) and refuses the other (`external_path`).
export const isEngineManaged = (space: Pick<SpaceInfo, 'managed'>): boolean => space.managed === true
