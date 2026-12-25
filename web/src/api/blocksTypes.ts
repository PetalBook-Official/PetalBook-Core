// The shapes of blocking (docs/api.md, "Blocking, and invitations to a space"), apart from the requests so that the
// mock can use them.

import type { PersonRef } from './peopleTypes.ts'

export interface Block {
  user: PersonRef
  created: string
}

// GET /api/account/blocks: newest first.
export interface BlockList {
  blocks: Block[]
}

// A space of the personal home the two are still both in.
export interface BlockedSharedSpace {
  id: string
  name: string
  canLeave: boolean
  canRemove: boolean
}

// A page the blocked person shared with the caller by name.
export interface BlockedSharedPage {
  space: string
  page: string
  title: string
}

// What PUT and POST answer.
export interface BlockAnswer {
  block: Block
  shared: BlockedSharedSpace[]
  pages: BlockedSharedPage[]
}

// POST /api/account/blocks: a whole username, starting with @, or a whole email address.
export interface BlockByText {
  user: string
}

export const MAX_BLOCKS = 1000
