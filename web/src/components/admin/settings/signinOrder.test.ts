import { describe, expect, it } from 'vitest'
import { afterOf } from './signinOrder'

// The keys in the order one Save writes them: as the draft does it, each after the one it waits for.
function order(typed: Record<string, unknown>, stored: Record<string, unknown> = {}) {
  const keys = Object.keys(typed)
  for (const key of [...keys]) {
    const first = afterOf(key, { typed: (k) => typed[k], stored: (k) => stored[k] })
    if (!first) continue
    const target = keys.indexOf(first)
    const at = keys.indexOf(key)
    if (target > at) {
      keys.splice(at, 1)
      keys.splice(target, 0, key)
    }
  }
  return keys
}

describe('the order of the sign-in writes', () => {
  it('turns single sign-on only off before the mode changes, and on after it', () => {
    const off = ['signin.ssoOnly', 'signin.mode']
    expect(order({ 'signin.mode': 'dual', 'signin.ssoOnly': false })).toEqual(off)
    const on = ['signin.mode', 'signin.ssoOnly']
    expect(order({ 'signin.ssoOnly': true, 'signin.mode': 'sso_redirect' })).toEqual(on)
  })

  it('lifts the requirement of passkeys before switching them off, and switches them on before requiring', () => {
    expect(order({ 'features.passkeys': false, 'signin.passkeyRoles': [] })).toEqual([
      'signin.passkeyRoles',
      'features.passkeys',
    ])
    expect(order({ 'signin.passkeyRoles': ['admin'], 'features.passkeys': true })).toEqual([
      'features.passkeys',
      'signin.passkeyRoles',
    ])
  })

  it('raises the longer session lifetime first and lowers it last', () => {
    const stored = { 'sessions.maxDays': 90, 'sessions.idleDays': 30 }
    expect(order({ 'sessions.idleDays': 100, 'sessions.maxDays': 120 }, stored)).toEqual([
      'sessions.maxDays',
      'sessions.idleDays',
    ])
    expect(order({ 'sessions.maxDays': 40, 'sessions.idleDays': 20 }, stored)).toEqual([
      'sessions.idleDays',
      'sessions.maxDays',
    ])
  })
})
