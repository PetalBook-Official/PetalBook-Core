import { allows, extOf } from './fileTypes.ts'

/** The files of a zip's list that are attachments a space with this rule does not take. */
export function refusedEntries(names: readonly string[], rule: readonly string[]): string[] {
  return names.filter((name) => {
    if (name.endsWith('/') || name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX')) return false
    const ext = extOf(name)
    return ext !== 'md' && ext !== 'markdown' && !allows(rule, ext)
  })
}
