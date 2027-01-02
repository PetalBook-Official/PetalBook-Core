import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/client'
import { tt } from '@/i18n/tenants'
import { settingError } from './draft'

const refused = (code: string, message: string) => new ApiError(400, code as ApiError['code'], message)

describe('what a line says of a refusal', () => {
  it("keeps the server's sentence for the daily text, which says what is wrong with it", () => {
    for (const code of ['invalid', 'not_found', 'rate_limited']) {
      const e = refused(code, 'There is no such interface: x.')
      expect(settingError(e, 'daily.default')).toBe(e.message)
      expect(settingError(e, 'daily.languages')).toContain('There is no such interface: x.')
    }
  })
  it('says it in the words of the page for every other setting', () => {
    expect(settingError(refused('invalid', 'raw words'), 'files.maxBytes')).toBe(tt.settings.errors.invalid)
  })
})
