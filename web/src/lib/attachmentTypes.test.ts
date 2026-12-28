import { describe, expect, it } from 'vitest'
import { fileAccept, noneCanBeDropped, notAdded, pictureAccept, sentName } from './attachmentTypes'
import { typeWords } from './typeWords'
import { t } from '@/i18n'

const ALL = ['*']
const SHOWN = ['@shown']
const OWN = ['jpg', 'jpeg', 'docx']

const file = (name: string, type: string) => ({ name, type })
const items = (...types: string[]) => types.map((type) => ({ kind: 'file', type }))

describe('the words for a rule', () => {
  const { shown, sep, one, noExtension, many } = t.files.types
  it('names a whole group, then single extensions', () => {
    expect(typeWords(SHOWN)).toBe(shown)
    expect(typeWords([...SHOWN, 'docx'])).toBe(`${shown}${sep}.docx`)
    expect(typeWords(OWN)).toBe(['.jpg', '.jpeg', '.docx'].join(sep))
  })
  it('says one message for several files', () => {
    expect(notAdded([{ name: 'a.docx', sent: 'a.docx' }], SHOWN)).toBe(one('a.docx', 'docx', shown))
    expect(notAdded([{ name: 'LICENSE', sent: 'LICENSE' }], SHOWN)).toBe(noExtension('LICENSE'))
    const two = [
      { name: 'a.zip', sent: 'a.zip' },
      { name: 'b.exe', sent: 'b.exe' },
    ]
    expect(notAdded(two, OWN)).toBe(many(2, `a.zip${sep}b.exe`, typeWords(OWN)))
  })
})

describe('the pickers', () => {
  it('asks nothing of a space that takes every type', () => {
    for (const rule of [undefined, ALL]) {
      expect(fileAccept(rule)).toBe('')
      expect(pictureAccept(rule)).toBe('image/*')
    }
  })
  it('offers JPEG first, never HEIC, and nothing where no picture may be', () => {
    expect(pictureAccept(SHOWN)!.startsWith('.jpg,image/jpeg,')).toBe(true)
    expect(fileAccept([...SHOWN, 'heic'])).not.toContain('image/heic')
    expect(fileAccept(OWN)).toContain('.docx')
    expect(pictureAccept(OWN)).not.toContain('webp')
    expect(pictureAccept(['docx'])).toBeNull()
  })
})

describe('the name a file is sent under', () => {
  const how = { asPicture: true, original: false, rule: SHOWN }
  it('a JPEG still called .heic is a .jpg', () => {
    expect(sentName(file('IMG_1.HEIC', 'image/jpeg'), how)).toBe('IMG_1.jpg')
  })
  it('a HEIC picture is judged as the JPEG it becomes, unless the original may go', () => {
    expect(sentName(file('IMG_1.heic', 'image/heic'), how)).toBe('IMG_1.jpg')
    expect(sentName(file('IMG_1.heic', ''), { ...how, original: true })).toBe('IMG_1.jpg')
    expect(sentName(file('IMG_1.heic', ''), { ...how, original: true, rule: ALL })).toBe('IMG_1.heic')
    expect(sentName(file('IMG_1.heic', ''), { ...how, asPicture: false })).toBe('IMG_1.heic')
  })
})

describe('what is dragged', () => {
  it('cannot be dropped only when every file is known not to be allowed', () => {
    expect(noneCanBeDropped(items('application/zip'), SHOWN)).toBe(true)
    expect(noneCanBeDropped(items('application/zip', 'image/png'), SHOWN)).toBe(false)
    expect(noneCanBeDropped(items(''), SHOWN)).toBe(false)
    expect(noneCanBeDropped(items('application/x-unheard-of'), SHOWN)).toBe(false)
    expect(noneCanBeDropped(items('application/zip'), ALL)).toBe(false)
    expect(noneCanBeDropped([{ kind: 'string', type: 'text/plain' }], SHOWN)).toBe(false)
  })
})
