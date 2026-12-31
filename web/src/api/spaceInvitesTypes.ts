// The invitations to spaces that wait for the caller (docs/api.md, "Blocking, and invitations to a space"), apart
// from the requests so that the mock can use them.

import type { PersonRef } from './peopleTypes.ts'
import type { SpaceRole } from './types.ts'

export interface SpaceInvite {
  space: { id: string; name: string }
  role: SpaceRole
  by: PersonRef
  created: string
  // The address of the caller's that was invited; absent when they were invited by username.
  email?: string
}

// GET /api/account/space-invites: newest first.
export interface SpaceInviteList {
  invites: SpaceInvite[]
}
