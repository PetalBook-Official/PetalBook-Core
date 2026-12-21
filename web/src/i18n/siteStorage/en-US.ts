// The site's storage organisation (3.6): the storage the site provides to every tenant, a GitHub organisation, in the
// storage mode "Site storage".

import type { SiteStorageMessages } from '../siteStorageTypes.ts'

export const siteStorageEn: SiteStorageMessages = {
  title: 'Site storage organisation',
  intro:
    'A site administrator can designate one GitHub organisation as the storage the site provides to every organisation on this site: each space gets its own private repository there (storage mode “Site storage”). Existing spaces do not move automatically; move them from To move when needed.',
  tos: 'GitHub’s terms do not welcome a service using it as general storage, and at volume it may rate limit or suspend the organisation. This is one optional way to store spaces, never the only copy: keep attachments on the server or in object storage where you can.',
  loadFailed: 'Could not load the site storage organisation',
  none: 'No site storage organisation yet: “Site storage” cannot be used, and nobody who picks it can make a space.',
  installation: 'Installation ID of the site’s App',
  installationHelp:
    'The ID of the PetalBook App’s installation on this GitHub organisation (the number at the end of the installation settings address on GitHub). An installation that no organisation on this site and no person holds is claimed for the site when you save.',
  installationInvalid: 'The installation ID is a positive whole number.',
  save: 'Use this installation',
  change: 'Switch to this installation',
  saving: 'Saving…',
  saved: 'Saved',
  saveFailed: 'Could not save the site storage organisation',
  checkFailed: 'Could not check the site storage organisation',
  removeFailed: 'Could not remove the site storage organisation',
  removeBody: '“Site storage” can no longer be used for new spaces. The repositories on GitHub are not touched.',
  removeInUse: (n: number) =>
    `${n} spaces (those in the recycle bin and repositories left behind by a move count) are stored in this organisation: they stay there, and it can be removed once they have moved.`,
  oldHelp:
    'Read only: these organisations still hold spaces (those in the recycle bin and repositories left behind by a move count), and their repositories stay where they are.',
  notInstalled:
    'The App was uninstalled from the GitHub organisation, or the installation was deleted: site storage cannot be used for now, and the spaces stored here lost access. Install the App again, then set it here once more.',
  errors: {
    not_site:
      'That installation is held by an organisation on this site or by a person, or it is not an installation of the site’s App.',
    not_organization: 'That installation is on a personal account: site storage must be a GitHub organisation.',
    host_not_allowed: 'This server does not allow that GitHub host.',
    rate_limited: 'Too many requests: try again in a moment.',
    provider_not_configured: 'This server has no GitHub App set up.',
    forbidden: 'You may not do that.',
  },
  rebuild: {
    title: 'Rebuild spaces from the repositories',
    help: 'When the server has lost its database, the spaces can be made again from the repositories in the organisation.',
    button: 'Rebuild spaces',
    dialogTitle: 'Rebuild spaces from the site storage organisation?',
    dialogBody:
      'The server reads the repositories in the organisation that carry the topic petalbook and, for each space it does not know, makes the space again (pages and history, and its attachment repository when there is one) in the organisation the repository names, or in the default one when that is gone or you are not in it. Members, roles, favourites and settings are not in a repository: a rebuilt space has you as its only owner, and can be handed over afterwards. Spaces the server knows are left alone.',
    planLine: (owner: string, installation: number) =>
      `Read the GitHub organisation ${owner} (installation ${installation})`,
    checking: 'Working out what will happen…',
    checkFailed: 'Could not work out what will happen',
    typeCount: (n: number) => `Type ${n} to confirm`,
    typeCountHelp: (n: number) => `Type ${n}, then press Start.`,
    cancel: 'Cancel',
    retry: 'Retry',
    start: 'Start rebuilding',
    starting: 'Starting…',
    stale: 'The site storage organisation changed since you were asked. Look again, then confirm.',
    lookAgain: 'Look again',
    expired: 'This confirmation has expired or was used. Start again.',
    states: {
      queued: 'Waiting',
      running: 'Rebuilding…',
      done: 'Rebuilt',
      interrupted: 'The server stopped and the rebuild did not finish; spaces already made stay.',
      failed: 'The rebuild stopped with an error',
      cancelled: 'The rebuild was cancelled',
    },
    progress: (done: number, total: number) => `${done} of ${total} repositories handled`,
    progressLabel: 'Progress of the rebuild',
    close: 'Close',
    madeTitle: (n: number) => (n === 1 ? '1 space made again' : `${n} spaces made again`),
    madeNone: 'Nothing to rebuild: the server knows the space of every repository in the organisation.',
    madeHelp: 'You are their only owner for now: hand them to whoever should have them (a transfer).',
    known: (n: number) => `${n} repositories belong to spaces the server already knows and were left alone.`,
    space: 'Space',
    tenant: 'Organisation',
    wanted: (tenant: string) =>
      `The repository names the organisation ${tenant}; the space went to another one (it is gone, or you are not in it)`,
    repository: 'Repository',
    assetsRepository: 'Attachments',
    failedTitle: 'Repositories that could not be rebuilt',
    errors: {
      busy: 'A rebuild is already running: wait for it to end.',
      no_site_storage: 'The site has no usable storage organisation.',
      forbidden: 'You may not do that.',
    },
  },
}
