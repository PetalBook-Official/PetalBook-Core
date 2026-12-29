// Which types of file may be attached, and which a page can show (docs/api.md, "Which types may be attached"). The
// lists are the engine's (engine/filetypes/types.json), so the two cannot come apart. A rule is what a Space says in
// `attachmentTypes`: ["*"], or extensions, among them "@shown" for all a page can show; absent means no rule. Judging
// here only saves a refusal: the server is the judge.

import data from '../../../engine/filetypes/types.json' with { type: 'json' }

export const ALL = '*'
export const AT_SHOWN = '@shown'
export const MAX_TYPES = 100

/** The types the files endpoint sends to be shown, in the order they are said. */
export const SHOWN_TYPES: readonly string[] = data.shown.map((t) => t.ext)
export const PICTURE_TYPES: readonly string[] = data.shown.filter((t) => t.kind === 'picture').map((t) => t.ext)

/** The groups of types the dialog of an own list offers. */
export const PRESETS: Readonly<Record<'documents' | 'archives' | 'photos' | 'media', readonly string[]>> = data.presets

const MEDIA = new Map<string, string>([...data.shown, ...data.known].map((t) => [t.ext, t.type.split(';', 1)[0]!]))
export const mediaTypeOf = (ext: string): string | undefined => MEDIA.get(ext)
/** Every extension whose media type is known. */
export const KNOWN_TYPES: readonly string[] = [...MEDIA.keys()]

const EXTENSION = /^[a-z0-9]{1,10}$/

/**
 * The extension of the name a file would be stored under, "" for one without (`engine/filetypes.Ext`, which runs the
 * same cases).
 */
export function extOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
  const dot = base.lastIndexOf('.')
  if (dot < 0) return ''
  // Go lower-cases the capital I with a dot to a plain i; toLowerCase would add a combining dot.
  const ext = base
    .slice(dot + 1)
    .replaceAll('\u0130', 'i')
    .toLowerCase()
  return EXTENSION.test(ext) ? ext : ''
}

export const isShownName = (name: string): boolean => SHOWN_TYPES.includes(extOf(name))

/** Whether a rule takes every file. */
export const anyType = (rule: readonly string[] | undefined): boolean => !rule?.length || rule.includes(ALL)

export function allows(rule: readonly string[] | undefined, ext: string): boolean {
  if (anyType(rule)) return true
  return rule!.some((t) => (t === AT_SHOWN ? SHOWN_TYPES.includes(ext) : ext !== '' && t === ext))
}

/** The rule with "@shown" written out, the types a page can show first. */
export function expandRule(rule: readonly string[]): string[] {
  if (rule.includes(ALL)) return [ALL]
  const out = rule.includes(AT_SHOWN) ? [...SHOWN_TYPES] : []
  for (const t of rule) if (t !== AT_SHOWN && !out.includes(t)) out.push(t)
  return out
}
