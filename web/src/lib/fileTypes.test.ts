import { describe, expect, it } from 'vitest'
import names from '../../../engine/filetypes/testdata/names.json'
import { allows, expandRule, extOf, isShownName, mediaTypeOf, PICTURE_TYPES, PRESETS, SHOWN_TYPES } from './fileTypes'

describe('file types', () => {
  // engine/filetypes runs the same cases.
  it.each(names as [string, string][])('takes the extension of %j as %j', (name, ext) => {
    expect(extOf(name)).toBe(ext)
  })

  it('knows what a page shows', () => {
    expect(SHOWN_TYPES.join(' ')).toBe('png jpg jpeg gif webp avif svg bmp ico mp3 m4a ogg wav mp4 webm mov pdf txt')
    expect(PICTURE_TYPES).toHaveLength(9)
    expect(isShownName('/a/b%20c.PDF')).toBe(true)
    expect(isShownName('a.md')).toBe(false)
  })

  it('judges by a rule', () => {
    expect(allows(undefined, 'exe')).toBe(true)
    expect(allows(['*'], '')).toBe(true)
    expect(allows(['@shown'], 'png')).toBe(true)
    expect(allows(['@shown'], 'docx')).toBe(false)
    expect(allows(['@shown'], '')).toBe(false)
    expect(allows(['docx'], 'png')).toBe(false)
    expect(allows(expandRule(['@shown', 'docx']), 'docx')).toBe(true)
    expect(expandRule(['@shown', 'docx'])).toHaveLength(19)
  })

  it('has a media type for every type it offers', () => {
    for (const ext of [...SHOWN_TYPES, ...Object.values(PRESETS).flat()]) expect(mediaTypeOf(ext)).toBeTruthy()
    expect(mediaTypeOf('txt')).toBe('text/plain')
  })
})
