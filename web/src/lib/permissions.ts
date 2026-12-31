// What the caller may do in a space. The server says it in `permissions` of the
// space; the app asks here and never compares role names, so a role added on
// the server later (a custom one, say) needs no change in the app.

import type { Permission, SpaceInfo } from '@/api/types'

type Held = Pick<SpaceInfo, 'permissions' | 'viaLink' | 'viaOrganization' | 'directRole' | 'viaGroups'>

// Whether the link of the space is all the caller has of it (docs/api.md, "A whole space by its link"): most of the
// space's routes are not open to them then, so what would ask those is not offered.
export function byLinkOnly(space: Held | null | undefined): boolean {
  return (
    !!space?.viaLink &&
    !space.viaOrganization &&
    !space.directRole &&
    !space.viaGroups &&
    !space.permissions.includes('members') &&
    !space.permissions.includes('manage')
  )
}

// Who came by the link sees the history only to undo: with the write permission.
export function seesHistory(space: (Held & Subject) | null | undefined): boolean {
  return !byLinkOnly(space) || !!space?.permissions.includes('write')
}

type Subject = Pick<SpaceInfo, 'permissions' | 'disabled' | 'readOnly'> | null | undefined

// A disabled space cannot be opened by anyone, whatever the permissions they
// would have, so it grants nothing here.
export function can(space: Subject, permission: Permission): boolean {
  return !!space && !space.disabled && space.permissions.includes(permission)
}

// Whether what changes a page, a folder or the space's files may be offered: the write permission, and the space not
// read only over a quota (then the server refuses every one of them). Deleting is not one of them: see `erase`.
export function canWrite(space: Subject): boolean {
  return can(space, 'write') && !space?.readOnly
}

export type SpacePermissions = Record<Permission, boolean> & {
  // May delete what is there (pages, folders, tags, templates): the write permission, also while the space is read
  // only over a quota, because deleting is the way out of it.
  erase: boolean
  // The quota the space is read only over, or null.
  quota: NonNullable<SpaceInfo['readOnly']> | null
}

// `write` is false while the space is read only over a quota, so every control that creates, saves, moves or renames
// goes away with it; `erase` stays.
export function permissionsOf(space: Subject): SpacePermissions {
  return {
    read: can(space, 'read'),
    write: canWrite(space),
    erase: can(space, 'write'),
    members: can(space, 'members'),
    manage: can(space, 'manage'),
    quota: space?.readOnly ?? null,
  }
}
