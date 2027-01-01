import type { GuestsMessages } from '../guestsTypes.ts'

export const guestsEn: GuestsMessages = {
  author: 'Guest',
  page: {
    edit: 'Edit',
    failed: 'Editing could not be started',
    limit: {
      place: 'Too many people are editing right now. Try again later.',
      full: 'This page does not accept edits from guests at the moment.',
    },
    question: {
      title: 'Answer to start editing',
      confirm: 'Continue',
      wrong: 'That answer is not correct. Try again.',
    },
    paused: 'This page does not accept edits from guests at the moment.',
    pausedText: 'This page does not accept edits from guests at the moment. You can copy your unsaved text.',
    held: 'The text you typed earlier could not be written into this page. You can copy it and keep it yourself.',
    content: 'Guests cannot add pictures from other sites, or add or change diagrams. Remove them and try again.',
    noFiles: 'Guests cannot add files.',
    resume: 'Answer the question again to go on saving.',
  },
  texts: {
    notice: (n: number) =>
      n === 1
        ? '1 text from a guest could not be written into this page'
        : `${n} texts from guests could not be written into this page`,
    noticePaused: 'Editing by guests is paused on this page',
    view: 'View',
    dismiss: 'Dismiss',
    title: 'Texts from guests',
    about: 'What guests typed that could not be written into the page. Each is deleted on the date shown.',
    loadFailed: 'The texts from guests could not be loaded.',
    none: 'No text is waiting.',
    at: (date: string) => `Text of ${date}`,
    why: {
      conflict: 'Conflicts with a change by somebody else',
      access: 'Editing by guests has ended',
      content: 'The content cannot be saved',
    },
    until: (date: string) => `Deleted on ${date}`,
    look: 'View text',
    lookAt: (date: string) => `View the text of ${date}`,
    back: 'Back to the texts from guests',
    copy: 'Copy text',
    copied: 'Text copied',
    remove: 'Delete',
    removeAt: (date: string) => `Delete the text of ${date}`,
    removeTitle: 'Delete this text?',
    removeText: 'This cannot be undone.',
    removed: 'Text deleted',
    removeFailed: 'Could not delete the text',
    changed: 'The guest has changed or taken back this text. The list is up to date again.',
    paused: {
      held: 'Too many texts are waiting, so editing by guests is paused. It resumes once some are deleted.',
      size: 'Guests have written as much into this page as they may, so editing by guests is paused.',
      space:
        'This space has too many texts from guests, so editing by guests is paused. It resumes once some are deleted.',
      site: 'This site has too many texts from guests, so editing by guests is paused. Contact a site administrator.',
      quota: 'Storage is almost full, so editing by guests is paused.',
    },
    more: 'Resume editing by guests',
    moreDone: 'Editing by guests has resumed',
    moreFailed: 'Could not resume',
    listAbout: 'What guests typed that could not be written into a page, listed by page.',
    deletedPage: 'Deleted page',
    count: (n: number) => (n === 1 ? '1 text' : `${n} texts`),
    oldest: (date: string) => `oldest from ${date}`,
    pausedShort: 'Paused',
  },
  admin: {
    tab: 'Texts from guests',
    loadFailed: 'The texts from guests could not be loaded.',
    none: 'There are no texts from guests.',
    full: 'The site has too many texts from guests, so editing by guests is paused on every page.',
    spaceFull: 'Space full',
    pageFull: 'A page is full',
    clear: 'Clear',
    clearNamed: (space: string) => `Clear the texts from guests in ${space}`,
    clearTitle: (space: string) => `Clear the texts from guests in ${space}?`,
    clearText: (n: number) =>
      n === 1
        ? '1 text will be permanently deleted. The members of the space can no longer see it.'
        : `${n} texts will be permanently deleted. The members of the space can no longer see them.`,
    cleared: (n: number) => (n === 1 ? '1 text cleared' : `${n} texts cleared`),
  },
}
