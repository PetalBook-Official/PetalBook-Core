// What the person may do in the space being shown, for what is listed by it: the server's answer, else that of last time
// (lib/known). While the list of spaces is being read the space is the one of the address, else the one used last.

import { tabSpace, useActiveSpace } from '@/api/hooks'
import { isKnown, spacePlace, useOrgPlace, usePresences, type Known } from './known'
import { can, canWrite } from './permissions'

export type Right = 'read' | 'write' | 'export' | 'manage' | 'members' | 'disabled'

export interface SpaceRights {
  // null: there is none, or none that is known.
  space: string | null
  // By the answers of last time: the server's are not in.
  last: boolean
  rights: Record<Right, Known>
}

export function useSpaceRights(): SpaceRights {
  const { id, spaces, resolving } = useActiveSpace()
  const org = useOrgPlace()
  const current = spaces.find((s) => s.id === id)
  const space = id ?? (resolving ? tabSpace() || null : null)
  const rights = usePresences<Right>(
    {
      read: current && can(current, 'read'),
      write: current && canWrite(current),
      // Absent in the answer is allowed.
      export: current && current.canExport !== false,
      manage: current && can(current, 'manage'),
      members: current && can(current, 'members'),
      disabled: current && current.disabled === true,
    },
    space === null ? null : spacePlace(org, space),
  )
  // (All of them are of one answer.)
  const last = !current && resolving && isKnown(rights.read)
  return { space: current || last ? space : null, last, rights }
}
