import type { BulkMessages } from '../bulkTypes.ts'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export const bulkEn: BulkMessages = {
  cancel: 'Cancel',
  setTitle: (n) => `Set a field of ${plural(n, 'page', 'pages')}`,
  setHelp:
    'The field is set to the same value in every selected page. The rest of each header, its order, and its comments are not changed.',
  field: 'Field',
  value: 'Value',
  propsGroup: (type) => `Properties of “${type}”`,
  headerGroup: 'Page fields',
  otherKey: 'Another property…',
  keyLabel: 'Property name',
  keyPlaceholder: 'The key in the page header',
  headers: {
    title: 'Title',
    subtitle: 'Subtitle',
    source: 'Source',
    created: 'Created',
    icon: 'Icon',
    color: 'Color',
  },
  removeField: 'Remove this field from the pages',
  apply: 'Apply',
  applying: 'Applying…',
  tagsTitle: (n) => `Change the tags of ${plural(n, 'page', 'pages')}`,
  tagsHelp: 'Separate tags with commas. Pages that already have (or already lack) the tags are not changed.',
  addTags: 'Add tags',
  removeTags: 'Remove tags',
  tagsNone: 'Enter at least one tag to add or remove.',
  tagsBoth: (tag) => `“${tag}” cannot be both added and removed.`,
  tagsMany: (max) => `Add at most ${max} tags and remove at most ${max}.`,
  refused: (n) => `Nothing was changed: ${plural(n, 'page', 'pages')} would reject the change.`,
  refusedCapped: (n) => `Only the first ${n} are listed; there may be more.`,
  unknownPage: '(a page no longer in the list)',
  failed: 'Could not apply the change',
  changed: (changed, pages) =>
    changed === pages
      ? `Changed ${plural(pages, 'page', 'pages')}`
      : `Changed ${changed} of ${plural(pages, 'page', 'pages')}; the rest needed no change`,
  unchanged: (pages) => `Nothing to change: ${plural(pages, 'page has', 'pages have')} it already`,
}
