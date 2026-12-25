// The spaces a phone's app keeps on the device (docs/design/apps.md, §6.8; server-spaces-offline.md, §4.3).
export const keptEn = {
  // Of each space, in its menu.
  keep: 'Keep on this device',
  keepFailed: 'The setting could not be changed. Try again later.',
  remove: {
    title: (space: string) => `Remove “${space}” from this device?`,
    text: 'Some changes in this space are only on this device. They will be deleted and cannot be recovered.',
    confirm: 'Remove and delete changes',
    cancel: 'Cancel',
  },
  // The step of the tour, also shown alone.
  offer: {
    title: 'Keep your pages at hand',
    body: 'Pages you have opened stay on this device. Your whole personal space can be kept here as well.',
    label: 'Keep your personal space on this device',
    help: 'View and edit it without a connection. The first copy and attachments wait for Wi‑Fi.',
    note: 'You can change this in the menu of the space at any time.',
    done: 'Continue',
  },
  // The marks of the lists.
  marks: {
    new: 'New',
    newHelp: 'New: the page is on this device and will be sent automatically',
    moved: 'Moved',
    movedHelp: 'Moved: the change is on this device and will be sent automatically',
    deleted: 'Deleted',
    deletedHelp: 'Deleted: the change is on this device and will be sent automatically',
    held: 'Not accepted',
    heldHelp: 'Not accepted: the change is kept on this device and cannot be sent as it is',
  },
  notice: {
    notSent: (space: string, reason: string) => `Changes in “${space}” were not sent: ${reason}`,
    conflicts: (n: number) =>
      n === 1
        ? 'A page was changed here and elsewhere. Both versions were kept.'
        : `${n} pages were changed here and elsewhere. Both versions of each were kept.`,
    view: 'View changes',
    dismiss: 'Dismiss',
  },
  // Why something was not sent; it follows a colon, or stands alone under the name of a page.
  why: {
    tooLarge: (limit: string) => `the page is larger than ${limit}.`,
    tooLargeUnknown: 'the page is too large.',
    name: 'some systems cannot store this name.',
    notAPage: 'the file is not a valid page.',
    notAFile: 'the file is not an ordinary file.',
    withHeld: 'it belongs with a file that cannot be sent.',
    refused: 'the server did not accept it.',
    unreadable: 'it cannot be read on this device.',
    several: (n: number) => `${n} files cannot be sent.`,
    readonly: 'you can no longer edit this space.',
    window: 'the server or this device did not accept some text.',
  },
  list: {
    title: 'Changes on this device',
    help: 'These changes are kept on this device and are not on the server.',
    none: 'All changes were sent.',
    loading: 'Loading…',
    kinds: {
      new: 'New',
      changed: 'Changed',
      moved: (from: string) => `Moved from ${from}`,
      movedOnly: 'Moved',
      renamed: (from: string) => `Renamed from ${from}`,
      deleted: 'Deleted',
      draft: 'Draft',
      unreadable: 'Cannot be read',
    },
    conflicts: 'Two versions kept',
    conflictsHelp: 'Compare the two pages, then delete the one you do not need.',
    original: 'Version on the server',
    copy: 'Version from this device',
    more: (n: number) => `and ${n} more`,
  },
  save: {
    saved: (when: string) => `Saved on this device, ${when}. It will be sent to the server automatically.`,
    savedName: 'Saved on this device',
  },
  signOut: {
    title: (n: number) => `Sign out with ${n} ${n === 1 ? 'change' : 'changes'} not sent?`,
    help: 'What was not sent is only on this device. Choose what happens to it.',
    more: (n: number) => `and ${n} more`,
    change: {
      new: (name: string) => `New: ${name}`,
      changed: (name: string) => `Changed: ${name}`,
      moved: (name: string) => `Moved: ${name}`,
      deleted: (name: string) => `Deleted: ${name}`,
    },
    // A space kept here goes with the sign-out, so its changes cannot stay.
    removes:
      'Spaces kept on this device are removed when you sign out. Changes that were not sent cannot be recovered.',
    export: 'Save as files',
    unsent: 'This device could not be cleared, because changes were not sent. Try again.',
  },
}
