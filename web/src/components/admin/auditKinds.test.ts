import { describe, expect, it } from 'vitest'
import registries from '@/api/generated/registries.json'
import { securityEn } from '@/i18n/security/en-US'
import { securityZhCN } from '@/i18n/security/zh-CN'
import { humaniseKind } from './auditView'

const registered = registries.auditCategories.flatMap((c) => c.kinds.map((k) => k.name))

describe('the labels of the audit kinds', () => {
  for (const [name, kinds] of [
    ['en', securityEn.audit.kinds],
    ['zh-CN', securityZhCN.audit.kinds],
  ] as const) {
    it(`${name} has a label for every registered kind and none for a kind that is gone`, () => {
      const labeled = Object.keys(kinds)
      expect(registered.filter((k) => !labeled.includes(k))).toEqual([])
      expect(labeled.filter((k) => !registered.includes(k))).toEqual([])
      expect(Object.values(kinds).filter((v) => !v.trim())).toEqual([])
    })
  }

  it('writes a kind newer than the bundle as a phrase, not as its raw id', () => {
    expect(humaniseKind('role_granted')).toBe('Role granted')
    expect(humaniseKind('login')).toBe('Login')
  })
})
