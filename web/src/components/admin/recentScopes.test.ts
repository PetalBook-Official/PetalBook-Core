import { beforeEach, describe, expect, it } from 'vitest'
import { forgetScopes, RECENT_SCOPES_MAX, recentScopes, rememberScope } from './recentScopes'

// The places a person entered lately, kept on the device for each person: ids only, newest first, at most five.
describe('the remembered console scopes', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the newest first, once each, and at most five', () => {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'b']) rememberScope('u1', id)
    expect(recentScopes('u1')).toEqual(['b', 'f', 'e', 'd', 'c'])
    expect(recentScopes('u1').length).toBe(RECENT_SCOPES_MAX)
    expect(JSON.parse(localStorage.getItem('pb.admin.recentScopes.u1')!)).toEqual(['b', 'f', 'e', 'd', 'c'])
  })

  it('is each person’s own', () => {
    rememberScope('u1', 'a')
    rememberScope('u2', 'b')
    expect(recentScopes('u1')).toEqual(['a'])
    expect(recentScopes('u2')).toEqual(['b'])
    expect(recentScopes(undefined)).toEqual([])
  })

  it('forgets the ones that no longer lead anywhere', () => {
    for (const id of ['a', 'b', 'c']) rememberScope('u1', id)
    forgetScopes('u1', ['b', 'z'])
    expect(recentScopes('u1')).toEqual(['c', 'a'])
    forgetScopes('u1', ['a', 'c'])
    expect(localStorage.getItem('pb.admin.recentScopes.u1')).toBeNull()
  })

  it('reads what it cannot use as nothing, and caps what was stored longer', () => {
    localStorage.setItem('pb.admin.recentScopes.u1', '{not json')
    expect(recentScopes('u1')).toEqual([])
    localStorage.setItem('pb.admin.recentScopes.u1', JSON.stringify(['a', 3, 'a', 'b', 'c', 'd', 'e', 'f', 'g']))
    expect(recentScopes('u1')).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
})
