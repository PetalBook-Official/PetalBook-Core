// The spaces an app keeps on the device (docs/design/apps.md, §6.8; server-spaces-offline.md, §4.3).
export const keptEn = {
  // Of each space, in its menu.
  keep: 'Keep on this device',
  keepFailed: 'The setting could not be changed. Try again later.',
  keepFull: 'There is not enough room on this device to keep the space. Free up space, then try again.',
  remove: {
    title: (space: string) => `Remove “${space}” from this device?`,
    text: 'Some changes in this space are only on this device. They will be deleted and cannot be recovered.',
    // It cannot be said whether there are any.
    unknown:
      'This space could not be checked for changes that were not sent. Any such changes will be deleted and cannot be recovered.',
    // In place of `text`, where all of the space goes.
    gone: 'This space is no longer on the server. Everything kept of it on this device will be deleted and cannot be recovered.',
    unshared:
      'You no longer have access to this space. Everything kept of it on this device will be deleted and cannot be recovered.',
    // And where there is no change, only what is kept beside the space.
    beside:
      'Texts or files of this space are kept separately on this device. They will be deleted and cannot be recovered.',
    // Asked once more, after one of those above.
    changed: (text: string) => `${text} What is in this space has changed. Please check it again.`,
    confirm: 'Remove and delete changes',
    // Of all of a space.
    confirmAll: 'Remove and delete',
    cancel: 'Cancel',
  },
  // The step of the tour, also shown alone.
  offer: {
    title: 'Keep your pages at hand',
    body: 'Pages you have opened stay on this device. Your whole personal space can be kept here as well.',
    label: 'Keep your personal space on this device',
    help: 'View and edit it without a connection. The first copy waits for Wi‑Fi, and attachments are downloaded when opened.',
    helpComputer:
      'View and edit it without a connection. The first copy waits while the connection is metered, and attachments are downloaded when opened.',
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
    notKept: (space: string, reason: string) => `“${space}” could not be kept on this device: ${reason}`,
    notCurrent: (space: string, reason: string) => `“${space}” on this device is not up to date: ${reason}`,
    // Texts that a server put back to an older state does not have, or for which the space had no place; files that were not
    // accepted and that nothing shows any more.
    aside: (n: number, space: string, days: number) =>
      n === 1
        ? `One text or file from “${space}” is only on this device and no longer in the space. It is deleted ${days} days after you dismiss this message or save it as a file.`
        : `${n} texts or files from “${space}” are only on this device and no longer in the space. They are deleted ${days} days after you dismiss this message or save them as files.`,
    saveFailed: 'The files could not be saved. Try again later.',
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
    contentMismatch:
      'its content does not match its extension, so the server did not take it. The file is kept on this device: save it elsewhere, put it in the drop area, or take it out of the page.',
    typeNotAllowed: (ext: string, types = '') =>
      `this space does not allow ${ext ? `.${ext} files` : 'files without an extension'}. Allowed: ${types}. The file is kept on this device: save it elsewhere, put it in the drop area, take it out of the page, or ask an administrator.`,
    refused: 'the server did not accept it.',
    copySetting: 'settings of a space can only be changed online.',
    missing: 'its content is neither on this device nor on the server.',
    unreadable: 'it cannot be read on this device.',
    newer: 'a newer version of the app saved it. Update the app to open it.',
    several: (n: number) => `${n} files cannot be sent.`,
    readonly: 'you can no longer edit this space.',
    unshared: 'this space is no longer shared with you.',
    gone: 'this space is no longer on the server.',
    disabled: 'this space is disabled.',
    restoring: 'this space is being restored.',
    signedOut: 'you are signed out on this device. Sign in again.',
    serverFull: 'the server is out of storage space.',
    deviceFull: 'the storage on this device is full.',
    tooOld: 'this version of the app is too old. Update the app.',
    names: 'some systems cannot store the names of some of its files.',
    otherState: 'the copy on this device no longer matches the space on the server.',
    window: 'the server or this device did not accept some text.',
  },
  list: {
    title: 'Changes on this device',
    help: 'Not yet sent to the server.',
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
      newer: 'Saved by a newer version',
    },
    conflicts: 'Two versions kept',
    conflictsHelp: 'Compare them, then delete the one you do not need.',
    original: 'Version on the server',
    copy: 'Version from this device',
  },
  // What one change is.
  diff: {
    back: 'Back to the changes',
    leave: 'Back',
    open: 'Open page',
    loading: 'Loading the change…',
    failed: 'The change could not be loaded',
    gone: 'This change cannot be shown. It may have been sent by now.',
    blocks: (n: number, inList: boolean) => `⋯ ${n} unchanged ${inList ? 'items' : 'paragraphs'}`,
    lines: (n: number) => `⋯ ${n} unchanged lines`,
    isNew: 'Not on the server. Everything is new.',
    isDeleted: 'Deleted on this device. This is what it was before.',
    deletedUnknown: 'Deleted on this device. What it was before cannot be shown.',
    serverUnknown: 'The version on the server is not available now. This is what is on this device.',
    tooLarge: 'This is too large for its changes to be shown here.',
    notText: 'This is not text, so its changes cannot be shown here.',
    unreadable: 'What is on this device cannot be read, so its changes cannot be shown.',
    newer: 'A newer version of the app saved it. Update the app to open it.',
    serverMissing: 'The version on the server was not kept on this device. This is what is on this device.',
    was: 'Was in',
    now: 'Now in',
    file: 'File',
    size: 'Size',
    top: 'Top level',
  },
  save: {
    saved: (when: string) => `Saved on this device, ${when}. It will be sent to the server automatically.`,
    savedName: 'Saved on this device',
    // Over the words of saving to a server (t.editor.save), where it is the app that does not take a text.
    failing: {
      sending: 'Saving. The latest changes are not saved yet.',
      noNetwork: 'PetalBook is not responding. The latest changes are kept on this device and are saved automatically.',
      noNetworkDrafted: 'PetalBook is not responding. The draft is on this device; the version is not saved yet.',
      failedDrafted: 'Could not save the version. The draft is on this device.',
      waiting: 'Cannot save right now. The latest changes are kept on this device and are saved again automatically.',
      waitingDrafted: 'The version is not saved yet; it is tried again automatically. The draft is on this device.',
      tryingDrafted: 'Trying to save the version again. The draft is on this device.',
    },
  },
  // A file of a space, opened by its link.
  file: {
    opening: 'Opening the file…',
    notHere: 'This file is not on this device. A connection is required to open it.',
    gone: 'This file no longer exists.',
    failed: 'The file could not be opened. Try again later.',
  },
  signOut: {
    title: (n: number) => `Sign out with ${n} ${n === 1 ? 'change' : 'changes'} not sent?`,
    help: 'Only on this device. Deleted changes cannot be recovered.',
    view: 'View changes',
    // Of the spaces below nobody can say whether something was not sent.
    unchecked: {
      title: 'Sign out without knowing whether all changes were sent?',
      help: 'These spaces could not be checked. Any changes in them that were not sent cannot be recovered once deleted.',
      // Beside changes that are known.
      more: (n: number) =>
        n === 1
          ? '1 more space could not be checked for changes that were not sent.'
          : `${n} more spaces could not be checked for changes that were not sent.`,
    },
    // Asked once more, as something else is there by now.
    changed: 'The list has changed. Please check it again.',
    change: {
      new: (name: string) => `New: ${name}`,
      changed: (name: string) => `Changed: ${name}`,
      moved: (name: string) => `Moved: ${name}`,
      deleted: (name: string) => `Deleted: ${name}`,
      unreadable: (name: string) => `Cannot be read: ${name}`,
      newer: (name: string) => `Saved by a newer version: ${name}`,
    },
    // Why they cannot be kept here, as other texts can.
    cannotStay: 'These changes cannot stay here, because spaces kept on this device are removed when you sign out.',
    // When they are saved as files.
    othersStay: 'If you save as files, your other items stay on this device.',
    gone: 'Deleted changes cannot be recovered.',
    // Lines of their own, for a space that goes as a whole.
    allGone: (space: string) => `Everything in “${space}” (no longer on the server)`,
    allUnshared: (space: string) => `Everything in “${space}” (you no longer have access)`,
    // No changes: texts and files kept beside a space, and whatever else the app has that the page cannot name.
    aside: (n: number, space: string) => `${n} ${n === 1 ? 'text or file' : 'texts or files'} no longer in “${space}”`,
    otherChanges: 'Other changes',
    otherChangesIn: (space: string) => `Other changes in “${space}”`,
    others: 'Other items on this device',
    // Of these alone.
    cannotSend: 'These items cannot be sent.',
    export: 'Save as files',
    unsent: 'This device could not be cleared, because changes were not sent. Try again.',
    // The app could not sign out.
    broken: {
      title: 'Delete the data on this device and sign out?',
      help: 'Signing out did not complete on this device. Deleting its data signs you out. Changes that were not sent are lost.',
      delete: 'Delete and sign out',
      stay: 'Stay signed in',
    },
    // After "A newer version of the app saved what is on this device. …" (apiErrors).
    newer: {
      title: 'Update the app first',
      stays: 'You can also sign out, and it stays on this device.',
      between: ' ',
      leave: 'Keep it and sign out',
    },
  },
}
