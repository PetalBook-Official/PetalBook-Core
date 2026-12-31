import { describe, expect, it } from 'vitest'
import { isLooser } from '@/api/strictness'
import { addReports, emptyReport } from '@/lib/importFiles'
import { refusedEntries } from '@/lib/refusedEntries'
import { cleanEntries, listOf } from './attachmentTypesList'

describe('the own list as it is typed', () => {
  it('cleans entries and brings the other spelling along', () => {
    expect(cleanEntries('.DOCX, psd psd、*.jpg，tif').exts).toEqual(['docx', 'jpeg', 'jpg', 'psd', 'tif', 'tiff'])
  })
  it('names the first wrong entry, with its last part where that would do', () => {
    expect(cleanEntries('zip tar.gz').wrong).toEqual({ entry: 'tar.gz', use: 'gz' })
    expect(cleanEntries('a+b').wrong).toEqual({ entry: 'a+b' })
  })
  it('stores "@shown" first and nothing it holds already', () => {
    expect(listOf(true, ['docx', 'png'])).toEqual(['@shown', 'docx'])
    expect(listOf(false, ['docx', 'png'])).toEqual(['docx', 'png'])
  })
  it('holds 100 entries', () => {
    const many = Array.from({ length: 100 }, (_, i) => `x${i}`).join(' ')
    expect(cleanEntries(many).exts).toHaveLength(100)
  })
})

describe('under "stricter only"', () => {
  const looser = (value: string[], floor: string[]) => isLooser('subset', 'list', undefined, value, floor)
  it('compares with "@shown" written out', () => {
    expect(looser(['png'], ['@shown'])).toBe(false)
    expect(looser(['@shown'], ['png'])).toBe(true)
    expect(looser(['@shown', 'docx'], ['@shown'])).toBe(true)
    expect(looser(['*'], ['@shown'])).toBe(true)
    expect(looser(['docx'], ['*'])).toBe(false)
  })
})

describe('an import', () => {
  it('counts as left out what is an attachment the space does not take', () => {
    const names = ['a.md', 'dir/', 'dir/b.docx', 'c.png', '.hidden/d.zip', '__MACOSX/e.zip', 'LICENSE']
    expect(refusedEntries(names, ['@shown'])).toEqual(['dir/b.docx', 'LICENSE'])
    expect(refusedEntries(names, ['*'])).toEqual([])
  })
  it('adds up what several reports left out by type', () => {
    const a = { ...emptyReport(), refusedTypes: { docx: 2 } }
    const b = { ...emptyReport(), refusedTypes: { docx: 1, '': 1 } }
    expect(addReports(a, b).refusedTypes).toEqual({ docx: 3, '': 1 })
    expect(addReports(emptyReport(), emptyReport()).refusedTypes).toBeUndefined()
  })
})
