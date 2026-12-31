// What differs when what is chosen to be added is an e-mail address (docs/api.md, "Inviting an address to a space").

import type { BatchRowOut } from '@/api/peopleTypes'
import type { MembersResponse } from '@/api/types'
import { tbl } from '@/i18n/blocking'
import type { RoleOption } from './csvImport'

// Whether the server sends mail, and whether a person without an account can make one here.
export type Adding = NonNullable<MembersResponse['adding']>

// An older server says nothing of it, and refuses what it does not do.
export const ADDING_UNSAID: Adding = { mail: true, registration: true }

// The id of a chosen address; a person's is their account's.
export const MAIL_PICK = 'mail:'
export const addressPickId = (email: string) => MAIL_PICK + email.toLowerCase()

export function inviteNotes({ mail, registration }: Adding): string[] {
  const words = tbl.members
  return [mail ? words.noteMail : words.noteNoMail, ...(registration ? [] : [words.noteNotOpen])]
}

// The roles and the one chosen among them: while an address is chosen, "Owner" is not to be had.
export function inviteRole(options: RoleOption[], role: string, ids: Iterable<string>) {
  const address = [...ids].some((id) => id.startsWith(MAIL_PICK))
  return {
    address,
    role: address && role === 'owner' ? 'editor' : role,
    options: address
      ? options.map((o) => (o.value === 'owner' ? { ...o, disabled: true, title: tbl.members.ownerLater } : o))
      : options,
  }
}

// Why a row of a batch did not go through, where the server says so by a code.
export function rowReason(code: BatchRowOut['code']): string | undefined {
  const words = tbl.members
  if (code === 'address_cannot_own') return words.ownerLater
  if (code === 'rate_limited') return words.hourLimit
  if (code === 'invites_full') return words.invitesFull
}
