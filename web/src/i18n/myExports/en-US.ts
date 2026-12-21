import type { MyExportsMessages } from '../myExportsTypes.ts'

export const myExportsEn: MyExportsMessages = {
  title: 'My exports',
  description: 'Exports made in the background are kept here for a few days, to download.',
  list: 'Exports',
  loadFailed: 'Your exports could not be loaded',
  empty: 'No exports yet.',
  limits: (kept, maxKept, used, maxBytes) => `${kept} of ${maxKept} kept · ${used} of ${maxBytes} used`,
  limitsLabel: 'Kept exports',
  state: {
    queued: 'Waiting',
    running: 'Being made',
    ready: 'Ready',
    failed: 'Failed',
    expired: 'Expired',
  },
  format: { md: 'Markdown files (zip)', site: 'HTML site (zip)', account: 'JSON files (zip)' },
  wholeSpace: 'Whole space',
  folder: (path) => `Folder: ${path}`,
  spaceGone: 'You can no longer open this space',
  expires: (days) => (days <= 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`),
  expiredOn: (when) => `Expired on ${when}`,
  reason: (text) => `Reason: ${text}`,
  warnings: (n) => (n === 1 ? '1 item could not be included' : `${n} items could not be included`),
  download: 'Download',
  downloadHint: 'If the download does not start, press Download again.',
  delete: 'Delete',
  cancel: 'Cancel export',
  deleteTitle: 'Delete this export?',
  deleteBody: 'The file is removed and cannot be brought back. You can export again if you need it.',
  cancelTitle: 'Cancel this export?',
  cancelBody: 'It stops, and nothing is kept.',
  keep: 'Keep it',
  keepGoing: 'Keep going',
  deleted: 'Export deleted',
  canceled: 'Export canceled',
  deleteFailed: 'The export could not be deleted',
  // The person's account data (Settings, Profile): what it holds, and where it stands.
  accountData: 'My account data',
  account: {
    title: 'Download my account data',
    copyTitle: 'Copy of my account data',
    copyHelp: 'A zip of what the server holds about your account, prepared in the background.',
    readyInList: 'Your copy is ready in My exports above. Delete it there to ask for a new one.',
    open: 'Request a copy…',
    dialogTitle: 'Request a copy of my account data',
    confirm: 'Request a copy',
    help: 'A zip of what the server holds about your account. It is prepared in the background and kept for a few days.',
    includesTitle: 'What is included',
    includes: [
      'Your profile, email addresses, language and the provider accounts you linked (names only, never tokens)',
      'The names and dates of your passkeys and API tokens (never their keys or values)',
      'Your organizations, groups and spaces, with your role in each',
      'Your notifications',
      'Your own sign-in and security records of the last 90 days',
    ],
    notIncluded:
      'The contents of your spaces are not included. Export each space from its settings; the zip lists the spaces you own, with a link to each.',
    limits: 'You can ask once in 24 hours. You will be asked to verify yourself again first.',
    // On the page of a disabled account (it cannot verify again, and its spaces are not reachable).
    notIncludedDisabled: 'The contents of your spaces are not included. The zip lists the spaces you own.',
    limitsDisabled: 'You can ask once in 24 hours.',
    startedDisabled: 'Your account data is being prepared. The file will appear on this page when it is ready.',
    button: 'Prepare my account data',
    starting: 'Asking…',
    started: 'Your account data is being prepared. We will notify you when it is ready.',
    status: 'Your last request',
    queued: 'Waiting to be prepared',
    running: 'Being prepared',
    ready: (size: string, days: number) =>
      `${size}. ${days <= 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`}.`,
    failed: 'It could not be made. You can ask again.',
    expired: 'It expired. You can ask again.',
    download: 'Download',
    loadFailed: 'The state of your last request could not be loaded',
    askFailed: 'Your account data could not be requested',
    // How long until the day's limit ends, from the minutes left (at least one).
    again: (minutes: number) => {
      const h = Math.floor(minutes / 60)
      const m = minutes % 60
      return `You can ask again in ${[h > 0 ? `${h} h` : '', m > 0 ? `${m} min` : ''].filter(Boolean).join(' ')}.`
    },
  },
  job: {
    button: 'Prepare in the background',
    confirmTitle: (format: string) => `Prepare “${format}” in the background?`,
    confirmBody:
      'It is made on the server, not downloaded now. When it is ready it appears under Settings, My data, and you are notified.',
    keep: 'Cancel',
    starting: 'Starting…',
    intro: (files, size) =>
      `This export is large (${files} files, about ${size}). It cannot be downloaded directly, but it can be prepared in the background and downloaded later.`,
    introPage: (files) => `This is too large to download directly (${files} files).`,
    started: 'It will be ready in a little while. We will notify you.',
    open: 'Open My exports',
    manage: 'Manage in My exports',
  },
}
