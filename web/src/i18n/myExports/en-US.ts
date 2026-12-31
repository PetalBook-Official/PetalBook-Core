import type { MyExportsMessages } from '../myExportsTypes.ts'

export const myExportsEn: MyExportsMessages = {
  title: 'My exports',
  description: 'Exports generated in the background, from every space. Each is deleted when it expires.',
  accountKept: (size) => `This includes the copy of your account data (${size}).`,
  accountActive:
    'The copy of your account data is also being generated. It counts towards the exports you can have in progress.',
  accountKeptLink: 'Manage it in Profile',
  list: 'Exports',
  loadFailed: 'Your exports could not be loaded',
  empty: 'No exports yet.',
  limits: (kept, maxKept, used, maxBytes) => `${kept} of ${maxKept} kept · ${used} of ${maxBytes} used`,
  limitsLabel: 'Kept exports',
  state: {
    queued: 'Queued',
    running: 'Generating',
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
  errors: {
    exports_full: 'Exports already take up all the space available to them. Delete some, or try again later.',
    no_pages: 'There are no pages to export there.',
    not_found: 'The space or the folder no longer exists.',
    export_forbidden: 'You can no longer export this space.',
    space_disabled: 'The space is disabled.',
    canceled: 'The export was canceled.',
    interrupted: 'The server stopped before the export was finished. Export again.',
    failed: 'The server could not generate the export. Try again later.',
  },
  lacks: {
    unreadable: 'The file could not be read.',
    bucket: 'The attachment bucket could not provide the file.',
    repository: 'The attachment repository could not provide the file.',
    name: 'The name of the file cannot be used in an archive.',
    recycled_bucket: 'The file is in the attachment bucket, which is not read for a space in the recycle bin.',
    recycled_repository:
      'The attachments are in the attachment repository, which is not read for a space in the recycle bin. REMOTE.txt has its address.',
    bucket_list: 'The list of files in the attachment bucket could not be read.',
    repository_list:
      'The attachment repository could not be read in full, so attachments that are not listed here may be missing. Export again later.',
    no_files: 'The files of the space were no longer on the server when it was deleted, so there are none to export.',
  },
  lackLine: (of, reason) => [...of, reason].join(': '),
  lackMore: (n) => `${n} more. NOT-INCLUDED.txt in the archive lists them all.`,
  missing: (n) => (n === 1 ? '1 attachment could not be included' : `${n} attachments could not be included`),
  warnings: 'Some content could not be included',
  missingList: 'NOT-INCLUDED.txt in the archive lists every attachment that is not included.',
  download: 'Download',
  downloadHint: 'If the download does not start, press Download again.',
  delete: 'Delete',
  cancel: 'Cancel export',
  deleteTitle: 'Delete this export?',
  deleteBody: 'The file will be deleted and cannot be restored. You can export again if needed.',
  cancelTitle: 'Cancel this export?',
  cancelBody: 'The export will stop, and no file will be kept.',
  keep: 'Keep it',
  keepGoing: 'Continue',
  deleted: 'Export deleted',
  canceled: 'Export canceled',
  deleteFailed: 'The export could not be deleted',
  // The person's account data (Settings, Profile): what it holds, and where it stands.
  accountData: 'My account data',
  account: {
    title: 'Download my account data',
    copyTitle: 'Copy of my account data',
    copyHelp: 'A zip of the data the server holds about your account, generated in the background.',
    readyNote: 'To request a new copy, delete this one first.',
    open: 'Request a copy',
    dialogTitle: 'Request a copy of my account data',
    confirm: 'Request a copy',
    help: 'A zip of the data the server holds about your account. It is generated in the background and kept for a limited time.',
    includesTitle: 'What is included',
    includes: [
      'Your profile, email addresses, language and the provider accounts you linked (names only, no tokens)',
      'The names and dates of your passkeys and API tokens (no keys or values)',
      'Your organizations, groups and spaces, with your role in each',
      'The updates in your Activity',
      'Your sign-in and security records from the last 90 days',
    ],
    notIncluded:
      'The contents of your spaces are not included. Export each space from its settings. The zip lists the spaces you own, with a link to each.',
    limits: 'You can request a copy once every 24 hours. You must verify your identity again before requesting.',
    // On the page of a disabled account (it cannot verify again, and its spaces are not reachable).
    notIncludedDisabled: 'The contents of your spaces are not included. The zip lists the spaces you own.',
    limitsDisabled: 'You can request a copy once every 24 hours.',
    startedDisabled: 'Your account data is being generated. The file will appear on this page when it is ready.',
    button: 'Generate my account data',
    starting: 'Requesting…',
    started: 'Your account data is being generated. You will be notified when it is ready.',
    status: 'Your previous request',
    ready: (size: string, days: number) =>
      `${size}. ${days <= 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`}.`,
    failed: 'You can request a copy again.',
    expired: 'You can request a copy again.',
    download: 'Download',
    loadFailed: 'The status of your previous request could not be loaded',
    askFailed: 'Your account data could not be requested',
    // How long until the day's limit ends, from the minutes left (at least one).
    again: (minutes: number) => {
      const h = Math.floor(minutes / 60)
      const m = minutes % 60
      return `You can request a copy again in ${[h > 0 ? `${h} h` : '', m > 0 ? `${m} min` : ''].filter(Boolean).join(' ')}.`
    },
  },
  job: {
    button: 'Generate in the background',
    keep: 'Cancel',
    starting: 'Starting…',
    intro: (files, size) => `This export is large (${files} files, about ${size}) and cannot be downloaded directly.`,
    where: (days) =>
      `The file is generated on the server in the background. You will be notified, and it is listed in My exports on the Import & export page. ${
        days === undefined
          ? 'It is deleted when it expires; the expiry is shown there.'
          : `It is kept for ${days === 1 ? '1 day' : `${days} days`}, then deleted.`
      }`,
    introPage: (files) => `This is too large to download directly (${files} files).`,
    started: 'The export is being generated in the background. You will be notified when it is ready.',
    open: 'Open My exports',
    manage: 'Manage in My exports',
  },
}
