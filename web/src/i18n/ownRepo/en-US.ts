import type { OwnRepoMessages } from '../ownRepoTypes.ts'

const spaces = (n: number) => (n === 1 ? '1 space' : `${n} spaces`)
// Whose they are; a part that counts none is not said.
const belonging = (p: number, o: number) => {
  const who = [p && (p === 1 ? '1 user' : `${p} users`), o && (o === 1 ? '1 organization' : `${o} organizations`)]
    .filter(Boolean)
    .join(' and ')
  return who && `, belonging to ${who}`
}

export const ownRepoEn: OwnRepoMessages = {
  rules: {
    notes: 'Where notes are stored',
    assets: 'Where attachments are stored',
    assetsHelp: 'Pictures, videos, and other files.',
    separate: 'Set attachments separately',
    separateOn: 'Notes and attachments each have their own place and last day.',
    separateOff: 'While off, attachments follow the notes.',
    assetsGrace: 'Grace period for attachments',
    assetsDays: 'Grace period for attachments (days)',
    assetsCounts: (counts: string) => `attachments: ${counts}`,
    assetsDaysHelp: 'After it, no attachment can be added. Notes can still be edited.',
    preview: 'After saving',
    noChange: 'No space is affected.',
    stay: (n) => `Nothing changes for ${spaces(n)}.`,
    ownAlready: (n) =>
      (n === 1 ? '1 space already uses' : `${n} spaces already use`) +
      (n === 1 ? ' its own repository.' : ' their own repositories.'),
    due: (n, p, o) => `${spaces(n)} must move${belonging(p, o)}.`,
    released: (n) => `${spaces(n)} no longer ${n === 1 ? 'has' : 'have'} a last day.`,
    lastDay: (day) => `The last day is ${day}.`,
    notesLabel: 'Notes',
    assetsLabel: 'Attachments',
    assetsDue: (n, p, o) => `${spaces(n)} must move${belonging(p, o)}.`,
    inHistory: 'Attachments in earlier versions still take up room on the site.',
    refused: {
      noPlatform: 'No platform is set up. Set one up under Connections first.',
      noOwnPlace:
        'The storage places under Storage & sync → Settings leave no repository of one’s own. Allow one first.',
      bucketLocked: 'Attachments are locked to the site’s bucket. Unlock them under Storage & sync → Settings first.',
      spaceLocked: 'Attachments are locked to stay with the notes. Unlock them under Storage & sync → Settings first.',
      noBucket: 'The site has no bucket, so attachments would have no unified place. Set up a bucket first.',
    },
    affectedAssets: (inGrace, overdue) => `Attachments: ${inGrace} in their grace period, ${overdue} past it.`,
  },
  pending: {
    title: 'Not done',
    none: 'Everyone is done.',
    people: 'Users',
    organizations: 'Organizations',
    filter: 'What is missing',
    all: 'All',
    notes: 'Notes',
    assets: 'Attachments',
    search: 'Search users',
    searchOrganizations: 'Search organizations',
    lacks: (parts) =>
      parts.length > 1 ? 'Missing notes and attachments' : `Missing ${parts[0] === 'notes' ? 'notes' : 'attachments'}`,
    spaces,
    reason: {
      move_failed: 'move failed',
      never_signed_in: 'never signed in',
      extended: 'prolonged',
      no_administrator: 'no administrator',
    },
    done: (n, total) => `${n} of ${spaces(total)}`,
    loadFailed: 'The list could not be read',
    more: 'Show more',
    actions: (name) => `Actions for ${name}`,
    prolong: 'Prolong…',
    prolongConfirm: 'Prolong',
    prolongTitle: (name) => `Prolong the last day for ${name}`,
    day: 'New last day',
    prolongHelp:
      'Read-only spaces can be edited again at once, and those concerned are told. This cannot be taken back.',
    prolongFailed: 'The last day could not be prolonged',
    prolonged: (n) => `The last day of ${spaces(n)} was prolonged.`,
    unchanged: 'The last day did not change.',
    present: (day) => `The last day is now ${day}.`,
    tooEarly: 'Choose a day after the present last day.',
    cancel: 'Cancel',
  },
  move: {
    home: {
      title: (n, assets) =>
        assets
          ? `Move the attachments of ${spaces(n)} to your own repositories`
          : `Move ${spaces(n)} to your own repositories`,
      left: (days, day, assets) =>
        `${days === 1 ? '1 day' : `${days} days`} left; the last day is ${day}. ${assets ? 'After it, no attachment can be added; notes can still be edited.' : 'After it, the spaces are read-only; nothing is deleted.'}`,
      overdue: (assets) =>
        assets
          ? 'The last day has passed. No attachment can be added; notes can still be edited.'
          : 'Spaces past their last day are read-only. Nothing was deleted.',
      start: 'Start moving',
      moving: 'Moving spaces',
      done: (done, total) => `${done} of ${total} done`,
      failed: (n) => `${spaces(n)} could not be moved`,
      view: 'View',
      later: 'Hide for today',
      dismiss: 'Dismiss',
    },
    title: (assets) => (assets ? 'Move attachments' : 'Move spaces'),
    movingTitle: 'Move progress',
    account: 'Move to',
    connectHelp: (p) => `Connect ${p || 'an account'} once to move all your spaces.`,
    connect: (p) => `Connect ${p || 'account'}`,
    accountsFailed: 'The connected accounts could not be read',
    onlyNotes: 'notes only',
    onlyAssets: 'attachments only',
    cancel: 'Cancel',
    syncSettings: 'Open sync settings',
    noOwner: 'The connected account cannot make repositories yet. Install the app under Connections first.',
    search: 'Search spaces',
    all: 'Select all',
    chosen: (n, total) => `${n} of ${total} selected`,
    repoName: (space) => `Repository name for ${space}`,
    andAssets: 'and an attachment repository',
    oneWay: 'A moved space cannot return to unified storage.',
    later: 'Later',
    start: (n, assets) => (assets ? 'Move attachments' : `Move ${spaces(n)}`),
    startFailed: 'The move could not be started',
    loadFailed: 'Could not be read',
    none: 'No space has to move.',
    noMatch: 'No space matches.',
    more: 'Show more',
    count: (done, total) => `${done} of ${spaces(total)}`,
    seconds: (s) => (s < 60 ? 'under a minute' : `about ${Math.round(s / 60)} min`),
    limited: (when, p) => `${p || 'The platform'} is limiting requests. The move goes on by itself at ${when}.`,
    keepRepos: (p) => `Do not delete these repositories on ${p || 'the platform'}.`,
    canClose: 'You can close this; the move goes on.',
    close: 'Close',
    waiting: 'Waiting',
    done: 'Done',
    canceled: 'Canceled',
    steps: {
      create: 'Making repositories',
      upload: 'Uploading',
      attachments: 'Moving attachments',
      switch: 'Switching',
    },
    bytes: (done, total) => `${done} of ${total}`,
    failed: 'Not moved',
    retry: 'Retry',
    rename: 'Change name',
    newName: 'New repository name',
    authorize: 'Authorize again',
    skipped: (n) => `${spaces(n)} did not start`,
    codes: {
      name_taken: 'A repository with this name already exists.',
      attachments_too_large:
        'Some attachments are over the platform’s limit for one file. Remove or replace them, then retry.',
      attachment_too_large: 'The repository refused an attachment as too large. Remove or replace it, then retry.',
      attachment_missing: 'An attachment is missing or damaged. Upload it again or remove it, then retry.',
      attachments_differ: 'Some attachments differ between the two places.',
      attachments_unreachable:
        'The attachment repository in use cannot be read. Open this space’s sync settings and change it there.',
      not_connected: 'The account’s authorization no longer works.',
      connection_expired: 'The account’s authorization no longer works.',
      connection_missing: 'The account’s authorization no longer works.',
      installation_gone: 'The app was uninstalled.',
      access_lost: 'The repository cannot be reached.',
      app_missing_permission: 'The app lacks a permission.',
      owner_not_allowed: 'This account cannot make repositories.',
      remote_unavailable: 'The repository made for this space is gone. Retrying makes another.',
      insufficient_storage: 'The server’s disk is full for the moment.',
      history_incomplete: 'The history is incomplete. Open this space’s sync settings and start again.',
      busy: 'This space is already being connected or moved.',
      move_cooldown: 'This space was moved recently. Try again later.',
      forbidden: 'You may not move this space.',
      nothing_to_move: 'There is nothing to move.',
      other: 'The move failed.',
    },
    fileSize: (path, size) => `${path} (${size})`,
  },
  assets: {
    address: 'Repository address',
    token: 'Token',
    way: 'How to connect',
    byAccount: 'Through an account',
    byAddress: 'Address and token',
    platform: 'Platform',
    repository: 'Repository (owner/name)',
    onlyOn: (p) => `Attachments have to be in a repository on ${p}, connected through an account.`,
    noPlatform: 'The platform that is required is not available now. Ask an administrator.',
    needAccount: (p) => `Connect your ${p} account first.`,
    openAccounts: 'Open Connections',
    wrongRepository: (p) => `Type owner/name, or the address of the repository on ${p}.`,
    sameRepository: 'This is the repository in use: only the way it is connected changes, and no file moves.',
    atTarget: 'This space is kept at a storage target, so an attachment repository cannot be connected by itself.',
    another: 'Change repository',
    anotherHelp:
      'The new repository must be empty. The space switches only after every file is copied and checked; the old one is not touched.',
    change: 'Change',
    changing: 'Checking…',
    changed: 'Moving to the new attachment repository.',
    changingTitle: 'Changing repository',
    stopped: 'The repository was not changed; the old one is still in use.',
    notEmpty: 'The new repository has files. Choose an empty one.',
    beingMoved: 'The attachments are being moved. Try again later.',
    notEnded: 'An earlier move of the attachments has not ended. Start that move again first.',
    switched: 'Now using the new repository',
    changeFailed: 'The repository could not be changed',
    cancel: 'Cancel',
    againTitle: 'Change repository without the missing files?',
    saved: 'Saved',
    againNoneTitle: 'Change repository?',
    againNone:
      'The old repository cannot be read. The server has a copy of every file it knows of; any that cannot be read will be listed as missing.',
    againBody: (count, size) =>
      count === null
        ? 'The old repository cannot be read. The server has no copy of some files; how many is not known.'
        : `The old repository cannot be read. The server has no copy of ${count === 1 ? '1 file' : `${count} files`}${size ? ` (${size})` : ''}.`,
    againReplaced: (count, size) =>
      `Another repository is now at the old address. To get back files that only the old repository has, rename the repositories back first, if the old one still exists.${
        count === null
          ? ' The server has no copy of some files; how many is not known.'
          : count > 0
            ? ` The server has no copy of ${count === 1 ? '1 file' : `${count} files`}${size ? ` (${size})` : ''}.`
            : ''
      }`,
    againKeeps:
      'The other files move to the new repository. Missing ones are listed here; upload them again under the same name to put them back. No page changes.',
    again: 'Change anyway',
    missing: (n, more) => `Missing files (${n}${more ? '+' : ''})`,
    missingHelp: 'Upload a file again under the same name to put it back.',
    unknownSize: 'size unknown',
    more: 'Show more',
    takeOff: 'Take off the list',
    takeOffTitle: 'Clear the list of missing files?',
    takeOffBody:
      'This only takes entries off the list. No page and no file is touched. Entries the server has a copy of stay.',
    takeOffConfirm: 'Take off',
    takenOff: (removed, kept) =>
      `${removed} taken off the list${kept ? `; ${kept} ${kept === 1 ? 'stays' : 'stay'} because the server has a copy` : ''}.`,
    connect: 'Connect',
    takeOffFailed: 'Could not take off the list',
  },
}
