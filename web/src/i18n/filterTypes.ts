import type { WordList } from '@/api/types'

export interface FilterMessages {
  refused: {
    // The title of the dialog that says why a page was not made public.
    title: string
    // Leads to the page, to change the text.
    open: string
    // `words`: what was refused, joined; '' when the answer named none.
    sentence: (words: string) => string
    // Around the contact address, where there is one.
    contactLead: (words: string) => string
    contactTail: string
    join: string
    // Before a line of the text: which part of the page it is in.
    fields: { title: string; slug: string; folder: string; body: string }
    place: (field: string) => string
    // Said by a screen reader before the marked word.
    marked: string
  }
  withheld: {
    title: string
    help: string
    contains: (words: string) => string
    // At the page itself, in its share dialog.
    atPage: (words: string) => string
    // Under the public title.
    publicTitle: (words: string) => string
    checkAgain: string
    stop: string
    shown: string
    checkFailed: string
    actions: (page: string) => string
    search: string
    none: string
    viewAll: (n: number) => string
    // Pages that are not shown and are not listed.
    more: (n: number) => string
  }
  words: {
    tab: string
    // What the filter does now, by the value of `moderation.filter`.
    mode: { refuse: string; flag: string; off: string }
    setting: string
    builtin: (n: number) => string
    site: (n: number) => string
    lists: string
    list: Record<WordList, string>
    help: Record<WordList, string>
    counted: (label: string, n: number) => string
    empty: string
    search: string
    none: string
    viewAll: (n: number) => string
    actions: (word: string) => string
    moveTo: (list: string) => string
    remove: string
    removed: (word: string) => string
    moved: (word: string, list: string) => string
    undo: string
    loadFailed: string
    changeFailed: string
    add: string
    addTitle: string
    addHelp: string
    listLabel: string
    wordsLabel: string
    typed: (n: number) => string
    submit: string
    cancel: string
    added: (n: number, moved: number, present: number) => string
    skipped: (n: number) => string
    reason: { short: string; long: string; characters: string }
    tooMany: (n: number) => string
    // The entry the filter itself wrote in a report.
    reporter: string
  }
}
