// Starting points for a new custom role: sets of permission keys that fit a common task. A template only fills the
// editor in; what is saved is what is ticked. Every key is one the registry offers to a custom role of that level.
import type { RoleLevel } from '@/api/types'

export type RoleTemplateId =
  'memberAdmin' | 'contentAdmin' | 'auditor' | 'spaceMembers' | 'spaceEditorMembers' | 'spaceManager'

export interface RoleTemplate {
  id: RoleTemplateId
  level: RoleLevel
  keys: string[]
}

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    id: 'memberAdmin',
    level: 'tenant',
    keys: [
      'tenant.users.read',
      'tenant.users.manage',
      'tenant.users.delete',
      'tenant.invites.manage',
      'tenant.groups.read',
      'tenant.groups.manage',
    ],
  },
  {
    id: 'contentAdmin',
    level: 'tenant',
    keys: [
      'tenant.spaces.create',
      'tenant.spaces.read',
      'tenant.spaces.manage',
      'tenant.recycle.read',
      'tenant.recycle.restore',
    ],
  },
  {
    id: 'auditor',
    level: 'tenant',
    keys: ['tenant.users.read', 'tenant.groups.read', 'tenant.spaces.read', 'tenant.usage.read', 'tenant.audit.read'],
  },
  { id: 'spaceMembers', level: 'space', keys: ['space.read', 'space.members.manage'] },
  { id: 'spaceEditorMembers', level: 'space', keys: ['space.read', 'space.write', 'space.members.manage'] },
  {
    id: 'spaceManager',
    level: 'space',
    keys: ['space.read', 'space.write', 'space.members.manage', 'space.manage'],
  },
]
