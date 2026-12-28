// What the web does with a space's rule on attachments (docs/api.md, "Which types may be attached"): it judges before
// anything is sent, says what was not added, and gives the pickers their types. The server is the judge all the same.

import { t } from '@/i18n'
import { allows, anyType, expandRule, extOf, KNOWN_TYPES, mediaTypeOf, PICTURE_TYPES } from './fileTypes'
import { typeWords } from './typeWords'

export type Rule = readonly string[] | undefined

type Named = { name: string; type: string }

const HEIC = /^image\/hei[cf](-sequence)?$/i

/** A HEIC or HEIF picture, which most browsers cannot show. */
export const isHeic = (file: Named): boolean =>
  HEIC.test(file.type) || (file.type === '' && ['heic', 'heif'].includes(extOf(file.name)))

const renamed = (name: string, ext: string) => `${name.replace(/\.[^./\\]+$/, '')}.${ext}`

/** A JPEG the system still calls `.heic` is a JPEG: it goes by what is in it. */
export const namedByContent = (file: Named): string =>
  file.type === 'image/jpeg' && ['heic', 'heif'].includes(extOf(file.name)) ? renamed(file.name, 'jpg') : file.name

/** Whether a HEIC picture is made a JPEG: always, but for an original that may go as it is. */
export const heicIsConverted = (original: boolean, rule: Rule): boolean => !(original && allows(rule, 'heic'))

/** The name a file is sent under, which is what its type is judged by. */
export function sentName(file: Named, how: { asPicture: boolean; original: boolean; rule: Rule }): string {
  if (how.asPicture && isHeic(file) && heicIsConverted(how.original, how.rule)) return renamed(file.name, 'jpg')
  return namedByContent(file)
}

/** What is said of files that were not added, in one message. `names` are the names they were chosen under. */
export function notAdded(refused: { name: string; sent: string }[], rule: Rule): string {
  const words = t.files.types
  const types = typeWords(rule ?? [])
  if (refused.length > 1) return words.many(refused.length, refused.map((f) => f.name).join(words.sep), types)
  const ext = extOf(refused[0]!.sent)
  return ext ? words.one(refused[0]!.name, ext, types) : words.noExtension(refused[0]!.name)
}

const dotted = (exts: readonly string[]) => [
  ...new Set(exts.flatMap((e) => [`.${e}`, ...(mediaTypeOf(e) ? [mediaTypeOf(e)!] : [])])),
]

// JPEG first: a phone that may hand a photo over in another format takes the first one it can.
const jpegFirst = (exts: readonly string[]) =>
  [...exts].sort((a, b) => Number(!/^jpe?g$/.test(a)) - Number(!/^jpe?g$/.test(b)))

/** The pictures a picker of pictures offers; none where no picture may be attached. */
export const pictureTypes = (rule: Rule): string[] => jpegFirst(PICTURE_TYPES.filter((e) => allows(rule, e)))

/** The `accept` of a picker of pictures, null when none may be chosen. */
export function pictureAccept(rule: Rule): string | null {
  if (anyType(rule)) return 'image/*'
  const types = pictureTypes(rule)
  return types.length ? dotted(types).join(',') : null
}

/** The `accept` of "Attach file": nothing for a space that takes every type. Never HEIC (Safari then converts others). */
export const fileAccept = (rule: Rule): string =>
  anyType(rule)
    ? ''
    : dotted(jpegFirst(expandRule(rule!)))
        .filter((x) => x !== 'image/heic')
        .join(',')

/**
 * Whether everything dragged is known not to be allowed. A browser tells media types while files are dragged, and no
 * names: a type that is not known to us may be allowed.
 */
export function noneCanBeDropped(items: Iterable<{ kind: string; type: string }>, rule: Rule): boolean {
  if (anyType(rule)) return false
  let some = false
  for (const item of items) {
    if (item.kind !== 'file') continue
    some = true
    const of = KNOWN_TYPES.filter((e) => mediaTypeOf(e) === item.type)
    // (A HEIC picture may still be made a JPEG, so it is left to the drop.)
    if (!item.type || HEIC.test(item.type) || !of.length || of.some((e) => allows(rule, e))) return false
  }
  return some
}
