import type { FilterMessages } from '../filterTypes.ts'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export const filterEn: FilterMessages = {
  refused: {
    title: 'This page cannot be made public',
    open: 'Open page',
    sentence: (words) =>
      words
        ? `This text cannot be made public. It contains: ${words}. Change it and try again.`
        : 'This text cannot be made public. Change it and try again.',
    contactLead: (words) =>
      words
        ? `This text cannot be made public. It contains: ${words}. Change it and try again, or write to `
        : 'This text cannot be made public. Change it and try again, or write to ',
    contactTail: ' if this is a mistake.',
    join: ', ',
    fields: { title: 'Title', slug: 'Address', folder: 'Folder', body: 'Text' },
    place: (field) => `${field}: `,
    marked: 'refused word: ',
  },
  withheld: {
    title: 'Not shown',
    help: 'The latest version of these pages contains a word that is not allowed. Earlier versions are not shown in their place.',
    contains: (words) => `Contains: ${words}`,
    atPage: (words) => `Not shown publicly. The latest version contains: ${words}.`,
    publicTitle: (words) => `This title is not shown, as it contains: ${words}. The public name stands in its place.`,
    checkAgain: 'Check again',
    stop: 'Stop being public',
    shown: 'The page is shown again.',
    checkFailed: 'Could not check the page',
    actions: (page) => `Actions for ${page}`,
    search: 'Search pages',
    none: 'No page matches.',
    viewAll: (n) => `View all ${n}`,
    more: (n) => `${plural(n, 'more page is', 'more pages are')} not listed here.`,
  },
  words: {
    tab: 'Word filter',
    mode: {
      refuse: 'Text with a refused word cannot be made public.',
      flag: 'Text with a listed word is published and a report is opened.',
      off: 'The filter is off. No text is checked.',
    },
    setting: 'Change setting',
    builtin: (n) => `The built-in list has ${plural(n, 'word')}.`,
    site: (n) => `The site’s ${n === 1 ? '1 word applies' : `${n} words apply`} here too.`,
    lists: 'List',
    list: { refuse: 'Refuse', flag: 'Flag', allow: 'Allow' },
    help: {
      refuse: 'Text with one of these words cannot be made public.',
      flag: 'Text with one of these words is published and a report is opened.',
      allow: 'A match that lies inside one of these does not count.',
    },
    counted: (label, n) => `${label} ${n}`,
    empty: 'No words in this list.',
    search: 'Search words',
    none: 'No word matches.',
    viewAll: (n) => `View all ${n}`,
    actions: (word) => `Actions for ${word}`,
    moveTo: (list) => `Move to ${list}`,
    remove: 'Remove',
    removed: (word) => `“${word}” removed`,
    moved: (word, list) => `“${word}” moved to ${list}`,
    undo: 'Undo',
    loadFailed: 'Could not load the words',
    changeFailed: 'Could not change the list',
    add: 'Add words',
    addTitle: 'Add words',
    addHelp: 'One word or phrase per line.',
    listLabel: 'List',
    wordsLabel: 'Words',
    typed: (n) => plural(n, 'word'),
    submit: 'Add',
    cancel: 'Cancel',
    added: (n, moved, present) =>
      [
        `${plural(n, 'word')} added`,
        moved > 0 ? `${moved} moved from another list` : '',
        present > 0 ? `${present} already there` : '',
      ]
        .filter(Boolean)
        .join(', '),
    skipped: (n) => `${plural(n, 'word was', 'words were')} not added:`,
    reason: { short: 'too short', long: 'too long', characters: 'no letters or digits' },
    tooMany: (n) => `At most ${n} words can be added at once.`,
    reporter: 'Word filter',
  },
}
