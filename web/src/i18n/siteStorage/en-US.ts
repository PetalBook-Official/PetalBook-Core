// The site's storage organization (3.6): the storage the site provides to every tenant, a GitHub organization, in the
// storage mode "Site storage".

import type { SiteStorageMessages } from '../siteStorageTypes.ts'

export const siteStorageEn: SiteStorageMessages = {
  title: 'Site storage organization',
  intro:
    'A site administrator can designate one GitHub organization as the storage the site provides to every organization on this site: each space gets its own private repository there (storage mode “Site storage”). Existing spaces do not move automatically; move them from To move when needed.',
  tos: 'GitHub’s terms discourage using it as general storage, and at high volume it may rate limit or suspend the organization. This is one optional way to store spaces, never the only copy: keep attachments on the server or in object storage where you can.',
  loadFailed: 'Could not load the site storage organization',
  none: 'No site storage organization yet: “Site storage” cannot be used, and no one who selects it can create a space.',
  installation: 'Installation ID of the site’s App',
  installationHelp:
    'The ID of the PetalBook App’s installation on this GitHub organization (the number at the end of the installation settings address on GitHub). An installation that no organization on this site and no person holds is claimed for the site when you save.',
  installationInvalid: 'The installation ID must be a positive whole number.',
  save: 'Use this installation',
  change: 'Switch to this installation',
  saving: 'Saving…',
  saved: 'Saved',
  saveFailed: 'Could not save the site storage organization',
  checkFailed: 'Could not check the site storage organization',
  removeFailed: 'Could not remove the site storage organization',
  removeBody: '“Site storage” can no longer be used for new spaces. The repositories on GitHub are not touched.',
  removeInUse: (n: number) =>
    `${n} spaces (those in the recycle bin and repositories left behind by a move count) are stored in this organization: they stay there, and it can be removed once they have moved.`,
  oldHelp:
    'Read only: these organizations still hold spaces (those in the recycle bin and repositories left behind by a move count), and their repositories stay where they are.',
  notInstalled:
    'The App was uninstalled from the GitHub organization, or the installation was deleted: site storage cannot be used for now, and the spaces stored here lost access. Install the App again, then set it here once more.',
  errors: {
    not_site:
      'That installation is held by an organization on this site or by a person, or it is not an installation of the site’s App.',
    not_organization: 'That installation is on a personal account: site storage must be a GitHub organization.',
    host_not_allowed: 'This server does not allow that GitHub host.',
    rate_limited: 'Too many requests. Try again later.',
    provider_not_configured: 'This server has no GitHub App set up.',
    forbidden: 'You do not have permission.',
  },
  toDelete: {
    title: 'Repositories to delete on GitHub',
    intro:
      'These repositories are no longer needed, but the server could not delete them. An entry is removed once GitHub confirms that its repository is gone.',
    help: [
      'The server deletes these repositories itself once the App’s installation has the Administration (write) permission. Until then it removes their content where it can, and the empty repository has to be deleted by hand.',
      'The repository ID is GitHub’s own and never changes. A name can be reused: if the ID of the repository you open is different (GitHub’s API shows it as “id”), it is another repository and must not be deleted.',
      'Removing the content is not the same as deleting: someone who knows the ID of an old commit may still be able to read it until GitHub cleans up.',
    ],
    count: (total: number, emptied: number) =>
      total === 1
        ? '1 repository.'
        : `${total} repositories, ${emptied} of them emptied. Those not emptied come first, then the ones that have waited longest.`,
    search: 'Search repositories to delete',
    checkNow: 'Check now',
    checked: (left: number) =>
      left === 0
        ? 'Checked. No repositories are left to delete.'
        : `Checked. ${left === 1 ? '1 repository is' : `${left} repositories are`} still to be deleted.`,
    states: { emptied: 'Emptied', content: 'Not emptied', changed: 'New content' },
    byHand: 'This repository needs to be deleted by hand on GitHub.',
    confirmFirst: 'Confirm before you delete this repository.',
    open: 'Open on GitHub',
    noAddress: 'Its address is not known, because its GitHub connection is no longer set up on this server.',
    plainAddress: 'This is not a valid https address, so it is shown as text only.',
    repositoryId: 'GitHub repository ID',
    space: 'Space ID',
    waiting: 'Waiting since',
    emptiedAt: 'Emptied at',
    nextLook: 'Next check',
    nextRound: 'In the server’s next round',
    roles: { content: 'Space repository', assets: 'Attachment repository' },
    why: { purged: 'The space was permanently deleted', moved_out: 'The space was moved elsewhere' },
    reasons: {
      '': 'The server has not processed it yet.',
      unavailable: 'GitHub could not be reached or is limiting requests. The server will try again.',
      not_installed:
        'The App is no longer installed in this organization, so GitHub cannot be asked. To clear this entry, install the App there again and set that organization as the site storage organization once more; the other organization can be set again afterwards.',
      protected: 'A rule on GitHub protects a branch or a tag, so the content could not be removed.',
      no_permission: 'The installation lacks the Contents (write) permission, so the content could not be removed.',
      unreachable:
        'The repository is gone, or it is not among the repositories chosen for the installation, in which case its content is still there. Let the installation cover all repositories, then check again.',
      moved: 'The repository is now in another GitHub organization. The server did not change it.',
      not_ours:
        'The repository’s description was not written by this server. The server did not change it. Open it to see what it holds, and delete it by hand on GitHub only if that is no longer needed.',
      other_space:
        'The repository does not name the space on record. The server did not change it. Open it to see what it holds, and delete it by hand on GitHub only if that is no longer needed.',
      in_use:
        'A space on this server may still need the repository. The server did not change it. Make sure that no space uses it, then delete it by hand on GitHub.',
      changed:
        'The repository was emptied, and content was added to it afterwards. The server neither changes nor deletes it. Confirm that the new content is not needed before you delete it.',
      other: 'The server could not remove the content.',
    },
  },
  rebuild: {
    title: 'Rebuild spaces from the repositories',
    help: 'When the server has lost its database, the spaces can be made again from the repositories in the organization.',
    button: 'Rebuild spaces',
    dialogTitle: 'Rebuild spaces from the site storage organization?',
    dialogBody:
      'The server reads the repositories in the organization that name the space they belong to and, for each space it does not know, makes the space again (pages and history, and its attachment repository when there is one) in the organization the repository names, or in the default one when that is gone or you are not in it. Members, roles, favorites and settings are not in a repository: a rebuilt space has you as its only owner, and can be handed over afterwards. Spaces the server knows are left alone.',
    planLine: (owner: string, installation: number) =>
      `Read the GitHub organization ${owner} (installation ${installation})`,
    checking: 'Calculating the effects…',
    checkFailed: 'Could not calculate the effects',
    typeCount: (n: number) => `Type ${n} to confirm`,
    typeCountHelp: (n: number) => `Type ${n}, then press Start.`,
    cancel: 'Cancel',
    retry: 'Try again',
    start: 'Start rebuilding',
    starting: 'Starting…',
    stale: 'The site storage organization changed since you were asked. Review it again, then confirm.',
    lookAgain: 'Review again',
    expired: 'This confirmation has expired or was used. Start again.',
    states: {
      queued: 'Waiting',
      running: 'Rebuilding…',
      done: 'Rebuilt',
      interrupted: 'The server stopped and the rebuild did not finish; spaces already made stay.',
      failed: 'The rebuild failed',
      cancelled: 'The rebuild was canceled',
    },
    progress: (done: number, total: number) => `${done} of ${total} repositories handled`,
    progressLabel: 'Progress of the rebuild',
    close: 'Close',
    madeTitle: (n: number) => (n === 1 ? '1 space made again' : `${n} spaces made again`),
    madeNone: 'Nothing to rebuild: the server knows the space of every repository in the organization.',
    madeHelp: 'You are their only owner for now: hand them to whoever should have them (a transfer).',
    known: (n: number) => `${n} repositories belong to spaces the server already knows and were left alone.`,
    space: 'Space',
    tenant: 'Organization',
    wanted: (tenant: string) =>
      `The repository names the organization ${tenant}; the space went to another one (it is gone, or you are not in it)`,
    repository: 'Repository',
    assetsRepository: 'Attachments',
    failedTitle: 'Repositories that could not be rebuilt',
    failed: {
      unreadable: 'The information about its space could not be read.',
      invalid: 'Its space ID is not one that this server uses.',
      duplicate: 'More than one repository names the same space, so none of them was used.',
      no_space: 'It holds the attachments of a space whose own repository is not in the organization.',
      leftover: 'It was left by a creation or a move that did not finish, so no space was made from it.',
      other: 'The space could not be made from it. The rebuild can be run again.',
    },
    errors: {
      busy: 'A rebuild is already running: wait for it to end.',
      no_site_storage: 'The site has no usable storage organization.',
      forbidden: 'You do not have permission.',
    },
  },
}
