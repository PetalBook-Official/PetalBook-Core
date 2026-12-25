import { describe, expect, it } from 'vitest'
import { HELD, NOT_CURRENT, NOT_SENT, SAID_ELSEWHERE } from '@/components/device/reasons'
import codes from './deviceCodes.json'
import { keptEn } from './kept/en-US'
import { keptZhCN } from './kept/zh-CN'

// deviceCodes.json is written by a Go test (client/phone/codes_test.go) from the words in the source of the engine that
// keeps spaces on a phone, so one that is added there fails this test until it has a text in both languages.
describe('what the engine says of the spaces it keeps', () => {
  const words = (key: string) =>
    [keptEn, keptZhCN].map((w) => {
      const text = w.why[key as keyof typeof w.why] as string | ((x: never) => string)
      return typeof text === 'function' ? text('1 MB' as never) : text
    })
  const said = (table: Readonly<Record<string, string>>) => {
    for (const [code, key] of Object.entries(table))
      for (const text of words(key)) {
        expect(text?.trim(), code).toBeTruthy()
        expect(text, code).not.toContain('undefined')
      }
  }

  it('has a text for each reason why something is not taken, and none it does not know', () => {
    expect(Object.keys(HELD).sort()).toEqual(codes.held)
    said(HELD)
  })
  it('has a text for each reason of a copy, or it is one that passes or is said by something else', () => {
    const all = new Set([...Object.keys(NOT_SENT), ...Object.keys(NOT_CURRENT), ...SAID_ELSEWHERE])
    expect([...all].sort()).toEqual(codes.reasons)
    for (const code of SAID_ELSEWHERE) expect([NOT_SENT[code], NOT_CURRENT[code]], code).toEqual([undefined, undefined])
    said(NOT_SENT)
    said(NOT_CURRENT)
  })
  it('has a word for everything that was done to a page', () => {
    for (const w of [keptEn, keptZhCN])
      expect(codes.kinds.filter((k) => !w.list.kinds[k as keyof typeof w.list.kinds])).toEqual([])
  })
})
