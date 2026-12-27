// The words of Settings, Storage: what the app takes on this device.

export const deviceStorageEn = {
  used: 'Used by PetalBook on this device',
  atLeast: (size: string) => `At least ${size}`,
  measuring: 'Calculating…',
  spaces: 'Kept spaces',
  spacesHelp: 'With their attachments, largest first.',
  attachments: 'Downloaded attachments',
  opened: 'Recently opened pages',
  onlyHere: 'Changes only on this device',
  local: 'Pages without an account',
  localSpaces: 'Spaces',
  localSpacesHelp: 'Largest first.',
  pages: 'Pages',
  localAttachments: 'Attachments',
  versions: 'Older versions and removed files',
  free: 'Free up space',
  attachmentsLimit: (size: string) => `Removed automatically above ${size}, least recently used first.`,
  openedLimit: (size: string, days: number) => `Removed automatically above ${size} or after ${days} days without use.`,
  remove: 'Remove',
  cancel: 'Cancel',
  close: 'Close',
  viewAll: (n: number) => `View all ${n}`,
  search: 'Search spaces',
  notSent: (n: number) => (n === 1 ? '1 change not sent' : `${n} changes not sent`),
  viewChanges: 'View changes',
  spaceTitle: (name: string) => `Remove “${name}” from this device?`,
  spaceText: (size: string) =>
    `This frees about ${size}. All pages and attachments stay on the server. Without a connection, the space can no longer be opened here.`,
  spaceTextUnknown:
    'All pages and attachments stay on the server. Without a connection, the space can no longer be opened here.',
  spaceUnsent: 'Some changes are only on this device. The space can be removed once they are sent.',
  lastCopy: 'The server no longer provides this space. This may be the last copy.',
  unshared: (day: string) =>
    `This space is no longer shared with you. The copy on this device is kept until ${day} and is then removed.`,
  unsharedGoes: 'This space is no longer shared with you. The copy on this device will be removed.',
  signedOut: 'You are signed out on this device. Sign in again to remove this space.',
  unsharedUnsent:
    'This space is no longer shared with you. Some changes are only on this device and can no longer be sent.',
  attachmentsTitle: 'Remove downloaded attachments?',
  attachmentsText: (size: string) =>
    `This frees about ${size}. The attachments stay on the server and are downloaded again when opened. Attachments needed for unsent changes are kept.`,
  openedTitle: 'Remove recently opened pages?',
  openedText:
    'The pages stay on the server. Opening them again requires a connection. Kept spaces and text that was not sent are not affected.',
  freed: (size: string) => `${size} freed`,
  failed: 'Could not be removed. Try again later.',
  unavailable: 'Not available',
  notCounted: 'The app itself, its updates and files you saved are not counted.',
  otherPlace: 'Spaces kept for your account are not counted here.',
  removedNotCounted: 'Removed spaces whose files remain on this computer are not counted here.',
  localNotCounted: 'Pages without an account are not counted here.',
}
