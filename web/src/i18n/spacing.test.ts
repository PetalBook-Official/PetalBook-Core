import { describe, expect, it } from 'vitest'
import { withName } from './spacing'

describe('a name inside a Chinese sentence', () => {
  it('has spaces where its edge is Latin or a digit, none where it is Chinese', () => {
    expect(withName('对', 'Acme', '开放')).toBe('对 Acme 开放')
    expect(withName('对', '唐诗社', '开放')).toBe('对唐诗社开放')
    expect(withName('对', '唐诗 2', '开放')).toBe('对唐诗 2 开放')
  })
  it('has none at the ends of the sentence or beside punctuation', () => {
    expect(withName('', 'Acme', '的所有成员')).toBe('Acme 的所有成员')
    expect(withName('来自', 'Acme', '')).toBe('来自 Acme')
    expect(withName('对', 'Acme', '？')).toBe('对 Acme？')
    expect(withName('对', 'Acme (US)', '开放')).toBe('对 Acme (US)开放')
    expect(withName('对', '', '开放')).toBe('对开放')
  })
})
