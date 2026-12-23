import { ApiError } from '@/api/client'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tr } from '@/i18n/roles'

// What a refusal means, in plain words.
export function memberError(e: unknown): string {
  if (!(e instanceof ApiError)) return t.members.failed
  switch (e.code) {
    case 'user_not_found':
      return t.members.errors.userNotFound
    case 'exists':
      return t.members.errors.exists
    case 'last_owner':
      return t.members.errors.lastOwner
    case 'personal_space':
      return t.members.errors.personalSpace
    case 'member_via_group':
      return e.message
    case 'space_disabled':
      return t.spaces.disabledTitle
    // A role the caller may not give in this space, or a member who holds more than they do.
    case 'forbidden':
      return (e.body as { reason?: unknown } | undefined)?.reason === 'outranked' ? tr.space.outranked : e.message
    case 'takeover_required':
      return tr.space.takeover
    default:
      return e.message || t.members.failed
  }
}

// What a refusal of a group call means, in plain words.
export function groupMemberError(e: unknown): string {
  if (!(e instanceof ApiError)) return t.members.failed
  switch (e.code) {
    case 'group_not_found':
    case 'not_found':
      return tg.space.errors.notFound
    case 'exists':
      return tg.space.errors.exists
    case 'group_limit':
      return tg.space.errors.limit
    case 'personal_space':
      return tg.space.errors.personalSpace
    case 'no_permission':
      return t.members.noManage
    // A role the caller may not give in this space, or a group that holds more than they do.
    case 'forbidden':
      return (e.body as { reason?: unknown } | undefined)?.reason === 'outranked' ? tr.space.outranked : e.message
    case 'takeover_required':
      return tr.space.takeover
    default:
      return e.message || t.members.failed
  }
}
