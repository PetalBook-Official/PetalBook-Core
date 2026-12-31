import { describe, expect, it } from 'vitest'
import { invitedPeople } from './spaceInvites'
import type { AddressInvite, PersonInvite } from './types'

describe('the invitations of a space', () => {
  it('have two shapes, and only those of people have an account to show', () => {
    const person: PersonInvite = {
      user: { id: 'B', username: 'bob', name: 'Bob' },
      role: 'editor',
      by: null,
      created: '2026-12-25T08:00:00Z',
    }
    const address: AddressInvite = {
      id: 'I',
      email: 'sam@example.org',
      role: 'viewer',
      by: null,
      created: '2026-12-25T08:00:00Z',
      state: 'waiting',
      expires: '2027-01-24T08:00:00Z',
      resend: null,
    }
    expect(invitedPeople([address, person])).toEqual([person])
    expect(invitedPeople(undefined)).toEqual([])
  })
})
