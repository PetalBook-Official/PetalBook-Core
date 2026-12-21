import { describe, expect, it } from 'vitest'
import { SIZE_KEYS, isSizeKey, sizeParts, sizeToBytes } from './bytes'

const GB = 1024 ** 3

describe('sizes typed as a number and a unit', () => {
  it('shows the largest unit that gives a whole number', () => {
    expect(sizeParts(1073741824)).toEqual({ text: '1', unit: 'GB' })
    expect(sizeParts(21474836480)).toEqual({ text: '20', unit: 'GB' })
    expect(sizeParts(1024 ** 4)).toEqual({ text: '1', unit: 'TB' })
    expect(sizeParts(104857600)).toEqual({ text: '100', unit: 'MB' })
    expect(sizeParts(10240)).toEqual({ text: '10', unit: 'KB' })
    expect(sizeParts(0)).toEqual({ text: '0', unit: 'GB' })
  })

  it('shows one decimal place where that is exact, else the nearest one decimal', () => {
    expect(sizeParts(1.5 * GB)).toEqual({ text: '1.5', unit: 'GB' })
    expect(sizeParts(1500 * 1024 ** 2)).toEqual({ text: '1500', unit: 'MB' })
    expect(sizeParts(1500000000)).toEqual({ text: '1.4', unit: 'GB' })
    expect(sizeParts(1000)).toEqual({ text: '0.98', unit: 'KB' })
  })

  it('never shows a size under 1 KB as 0, and rolls over to the next unit', () => {
    expect(sizeParts(1)).toEqual({ text: '0.01', unit: 'KB' })
    expect(sizeParts(100)).toEqual({ text: '0.1', unit: 'KB' })
    expect(sizeParts(1023)).toEqual({ text: '1', unit: 'KB' })
    expect(sizeParts(1048575)).toEqual({ text: '1.0', unit: 'MB' })
    expect(sizeParts(1024 ** 3 - 1)).toEqual({ text: '1.0', unit: 'GB' })
  })

  it('shows nothing for no value, in the unit most settings use', () => {
    expect(sizeParts(null)).toEqual({ text: '', unit: 'GB' })
  })

  it('reads a number and a unit as bytes, base 1024', () => {
    expect(sizeToBytes('2', 'GB')).toBe(2147483648)
    expect(sizeToBytes('1.5', 'GB')).toBe(1610612736)
    expect(sizeToBytes('1', 'TB')).toBe(1024 ** 4)
    expect(sizeToBytes('512', 'KB')).toBe(524288)
    expect(sizeToBytes('0', 'MB')).toBe(0)
  })

  it('reads an empty text as none and anything else that is no size as invalid', () => {
    expect(sizeToBytes('', 'GB')).toBeNull()
    expect(sizeToBytes('  ', 'GB')).toBeNull()
    expect(sizeToBytes('-1', 'GB')).toBeUndefined()
    expect(sizeToBytes('abc', 'GB')).toBeUndefined()
    expect(sizeToBytes('1e3', 'GB')).toBeUndefined()
  })

  it('knows the settings that count bytes, from one list', () => {
    for (const k of [
      'quota.bytes',
      'quota.bytesPerPerson',
      'files.maxBytes',
      'drop.maxBytes',
      'drop.maxFileBytes',
      'storage.pinnedBytes',
      'storage.localSpaces.maxBytes',
      'storage.siteBudget',
      'exports.maxBytes',
      'exports.bytesPerPerson',
    ])
      expect(isSizeKey(k), k).toBe(true)
    expect(isSizeKey('quota.pages')).toBe(false)
    expect(isSizeKey('recycle.days')).toBe(false)
    expect(SIZE_KEYS.size).toBe(10)
  })
})
