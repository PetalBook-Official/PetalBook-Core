// The drop area (docs/api.md, "Drop area"): a place of one's own between one's own devices.

import type { DropMessages } from '../dropTypes.ts'

export const dropEn: DropMessages = {
  nav: 'Drop area',
  shortcut: 'Alt+Shift+D',
  title: 'Drop area',
  description:
    'Temporarily keep a piece of text, a link, or a file here and retrieve it on another device. Only you can see it, and nothing here goes into a space.',
  add: {
    label: 'Put in the drop area',
    placeholder: 'Type or paste text or a link here; you can also paste a picture or drag files in',
    button: 'Add',
    files: 'Choose files',
    cancel: (name: string) => `Cancel uploading ${name}`,
    cancelTitle: 'Cancel',
    processing: 'Processing…',
    sending: (name: string) => `Uploading ${name}…`,
    added: 'Added to the drop area',
    dropHere: 'Drop to put the files in the drop area',
    needText: 'Enter some content first.',
  },
  list: {
    label: 'What is in the drop area',
    empty: 'Nothing here yet. Paste text or a picture, or drag in a file, and it appears on your other devices.',
    more: 'Show more',
    loading: 'Loading…',
    failed: 'Could not load the drop area.',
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
    copyFailed: (keys) => `Could not copy automatically. The text is selected; press ${keys}.`,
    download: 'Download',
    pin: 'Pin',
    unpin: 'Unpin',
    pinned: 'Pinned',
    toInbox: 'Move to inbox',
    movedToInbox: 'Moved to your inbox',
    openPage: 'Open',
    delete: 'Delete',
    deleteSure: 'Delete permanently?',
    deleted: 'Deleted',
    openLink: 'Open link',
    expires: (when: string) => `Deleted ${when}`,
    keeps: 'Never deleted automatically',
    size: (n: string) => n,
    when: (when: string) => when,
  },
  usage: {
    label: 'Storage used',
    of: (used: string, max: string) => `${used} of ${max}`,
    count: (n: number, max: number) => `${n} of ${max} items`,
  },
  expiry: {
    label: 'Delete items after',
    hint: 'Items past this time are permanently deleted, without a recycle bin; pinned items are kept. Items already here follow the new setting.',
    d1: '1 day',
    d7: '7 days',
    d30: '30 days',
    never: 'Never',
    saved: 'Saved',
    confirmTitle: 'Delete items now?',
    confirmBody: (n: number, more: boolean) =>
      more && n === 0
        ? 'A shorter time permanently deletes every item past it now. The list is not fully loaded, and there may be such items.'
        : more
          ? `A shorter time permanently deletes at least ${n} items now. More items may be past it than the list has loaded.`
          : `A shorter time permanently deletes ${n === 1 ? '1 item' : `${n} items`} now.`,
    confirmAction: 'Delete and change',
    cancel: 'Cancel',
  },
  stream: {
    offline: 'Live updates are not available; the list refreshes periodically.',
  },
  tooLarge: (name: string, size: string, limit: string) =>
    `“${name}” (${size}) is over the limit of ${limit} for a single file.`,
}
