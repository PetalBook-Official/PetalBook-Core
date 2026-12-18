// The drop area (docs/api.md, "Drop area"): a place of one's own between one's own devices.

import type { DropMessages } from '../dropTypes.ts'

export const dropEn: DropMessages = {
  nav: 'Drop area',
  shortcut: 'Alt+Shift+D',
  title: 'Drop area',
  description:
    'Keep a text, a link or a file here for a moment and take it on another device. Only you see it, and nothing here goes into a space.',
  add: {
    label: 'Put in the drop area',
    placeholder: 'Type or paste a text or a link here; you can also paste a picture or drag files in',
    button: 'Add',
    files: 'Choose files',
    cancel: (name: string) => `Cancel sending ${name}`,
    cancelTitle: 'Cancel',
    processing: 'Processing…',
    sending: (name: string) => `Sending ${name}…`,
    added: 'Added to the drop area',
    dropHere: 'Drop to put the files in the drop area',
    needText: 'Write something first.',
  },
  list: {
    label: 'What is in the drop area',
    empty: 'Nothing here yet. Paste a text or a picture, or drag in a file, and it appears on your other devices.',
    more: 'Show more',
    loading: 'Loading…',
    failed: 'The drop area could not be read.',
    retry: 'Try again',
  },
  item: {
    text: 'Text',
    link: 'Link',
    file: 'File',
    image: 'Picture',
    showMore: 'Show more',
    showLess: 'Show less',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'It could not be copied for you: the text is selected, press Ctrl+C (⌘+C).',
    download: 'Download',
    pin: 'Pin',
    unpin: 'Unpin',
    pinned: 'Pinned',
    toInbox: 'Move to inbox',
    movedToInbox: 'Moved to your inbox',
    openPage: 'Open',
    delete: 'Delete',
    deleteSure: 'Delete for good?',
    deleted: 'Deleted',
    openLink: 'Open link',
    expires: (when: string) => `Deleted ${when}`,
    keeps: 'Never deleted automatically',
    size: (n: string) => n,
    when: (when: string) => when,
  },
  usage: {
    label: 'Room used',
    of: (used: string, max: string) => `${used} of ${max}`,
    count: (n: number, max: number) => `${n} of ${max} items`,
  },
  expiry: {
    label: 'Delete items after',
    hint: 'What is past it is deleted for good, with no recycle bin; pinned items are kept. Items already here follow the new choice.',
    d1: '1 day',
    d7: '7 days',
    d30: '30 days',
    never: 'Never',
    saved: 'Saved',
    confirmTitle: 'Delete items now?',
    confirmBody: (n: number, more: boolean) =>
      more
        ? `A shorter time deletes at least ${n} of the items now, for good. More may be past it than the list has loaded.`
        : `A shorter time deletes ${n === 1 ? '1 item' : `${n} items`} now, for good.`,
    confirmAction: 'Delete and change',
    cancel: 'Cancel',
  },
  stream: {
    offline: 'Live updates are not available; the list refreshes now and then.',
  },
  tooLarge: (name: string, size: string, limit: string) =>
    `“${name}” (${size}) is over the limit of ${limit} for one file.`,
}
