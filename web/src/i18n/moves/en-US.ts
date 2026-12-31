// Where a space is stored (3.6): the card in its settings, with the dialog that changes it, and the list of what is to
// move in the administration.

import type { MovesMessages } from '../movesTypes.ts'

export const movesEn: MovesMessages = {
  title: 'To move',
  intro:
    "New spaces are stored according to the organization's current rules; existing spaces are not moved automatically. A move leaves notes, drafts, links, and favorites as they are, and the old repositories unchanged.",
  loadFailed: 'Could not load the spaces to move',
  empty: 'Nothing to move: every space is where new spaces are stored.',
  unusable:
    "The target is not usable yet: the organization's storage target is missing or not working. Set it up under Storage target first; nothing can be moved until then.",
  to: {
    server: 'this server',
    own: 'your own repository',
    tenant: "the organization's storage",
    site: "the site's storage",
  },
  places: {
    server: 'This server',
    own: 'Your own repository',
    tenant: "The organization's storage",
    site: "The site's storage",
  },
  list: {
    moveTo: (to: string) => `Move to ${to}`,
    done: (done: number, total: number) => `${done} of ${total} done`,
    left: (n: number) => `${n} to move`,
    leftSome: (n: number) => `More than ${n} to move`,
    progressLabel: 'Progress of all moves',
    viewAll: (n: number) => `View all ${n}`,
    allTitle: 'Spaces to move',
    search: 'Search spaces',
    failed: 'Failed',
    until: (when: string) => `Continues at ${when}`,
    soon: 'Continues in a moment',
  },
  move: 'Move',
  moveFor: (name: string) => `Move “${name}”`,
  retryFor: (name: string) => `Retry moving “${name}”`,
  moveAll: 'Move all',
  moveShown: (n: number) => `Move the first ${n}`,
  loadMore: 'Show more',
  disabledSpace: 'Disabled',
  ownByOwner: 'The owner of each space connects a repository in the settings of the space.',
  moveFailed: 'Could not start the move',
  bulkLabel: 'Move',
  blockers: {
    one_way: 'It is kept in a repository of its own and does not go back to shared storage.',
    busy: 'It is being moved, or another job is changing where it is kept.',
    conflict: 'It cannot be moved there now.',
    no_storage_target: 'The organization has no usable storage target.',
    no_site_storage: 'The site has no usable storage organization.',
    setting_restricted: 'The administrators do not allow that place.',
    space_full: 'The server does not have enough room for it.',
    quota_exceeded: 'Moving it would exceed a quota.',
    forbidden: 'You do not have permission to move it.',
    not_found: 'Space not found.',
    attachments_stay: 'Its attachments stay on the PetalBook server, which has to be confirmed first.',
    move_cooldown: 'It was moved recently and cannot be moved again yet.',
  },
  cooldownUntil: (when: string) => `It was moved recently. It may be moved again after ${when}.`,
  // A bulk move only queues the moves: each space has a job of its own.
  bulk: {
    queuing: 'Queuing the moves',
    queued: 'The moves are queued',
    queuedAll: (n: number) =>
      n === 1
        ? '1 space is queued. It is moved in the background; the list shows its progress.'
        : `${n} spaces are queued. Each is moved separately in the background; the list shows the progress.`,
    queuedSome: (ok: number, bad: number) =>
      `${ok} queued to move, ${bad} not queued. The list shows the progress of each move.`,
    notQueued: 'Spaces that were not queued',
  },
  planWillNot: 'These cannot move now and will be skipped',
  planLine: (from: string, to: string) => `${from} → ${to}`,
  card: {
    title: 'Storage location',
    now: {
      server: 'Notes are stored on the PetalBook server',
      own: 'Notes are kept in sync with this repository',
      tenant: "Notes are stored in the organization's repository",
      site: "Notes are stored in the site's repository",
    },
    change: 'Change',
    manage: 'Manage',
    synced: (when: string) => `Synced ${when}`,
    today: (time: string) => `today at ${time}`,
    yesterday: (time: string) => `yesterday at ${time}`,
    tomorrow: (time: string) => `tomorrow at ${time}`,
    day: (day: string) => `on ${day}`,
    moved: (when: string) => `Moved ${when}`,
    movedUntil: (when: string, again: string) => `Moved ${when}. It can be changed again ${again}`,
    until: (again: string) => `It can be changed again ${again}`,
    movingTo: (to: string) => `Moving to ${to}`,
    moving: 'Moving',
    connectingTo: (name: string) => `Connecting to ${name}`,
    connecting: 'Connecting to the repository',
    leave: 'You can leave this page and keep writing. Saving pauses briefly at the final switch',
    switching: 'Switching over. Saving pauses briefly and resumes automatically',
    step: (n: number, total: number) => `Step ${n} of ${total}`,
    moveProgress: 'Progress of the move',
    connectProgress: 'Progress of the connection',
    moveFailedTo: (to: string) => `Could not move to ${to}`,
    moveFailed: 'The move did not finish',
    connectFailed: 'Could not connect to the repository',
    still: (where: string) => `Notes are still in ${where}. Nothing is lost`,
    stillAt: (name: string) => `Notes are still in ${name}. Nothing is lost`,
    retry: 'Retry',
    retrying: 'Retrying…',
    close: 'Dismiss',
  },
  change: {
    title: 'Change the storage location',
    recommended: 'Recommended',
    back: 'Back',
    places: {
      server: 'Stored on the PetalBook server',
      own: 'GitHub, GitLab, Gitea, and others, connected step by step',
      tenant: 'Automatic, nothing to set up',
      site: 'Automatic, nothing to set up',
    },
    assetsFirst: 'Attachments are stored separately. Move them back into the space first',
    serverFirst: 'Move to this server first, then connect your own repository',
    wait: (when: string) => `Moved recently. It can be moved again ${when}`,
    moveTo: (to: string) => `Move to ${to}`,
    keeps: {
      server: 'Notes, drafts, links, and favorites stay as they are.',
      own: 'Notes, drafts, links, and favorites stay as they are, and the old repository is not changed.',
      tenant: 'Notes, drafts, links, and favorites stay as they are, and the old repository is not changed.',
      site: "Notes, drafts, links, and favorites stay as they are. The old repository in the site's storage is deleted after its retention period.",
    },
    cooldown: (hours) =>
      `After a move, the space cannot be moved again for ${hours === 1 ? 'an hour' : `${hours} hours`}.`,
    start: 'Move',
    starting: 'Starting the move…',
  },
  manage: {
    title: 'Manage the repository',
  },
  cooldown: (when: string) => `This space was moved recently. It may be moved again after ${when}.`,
  // Why a move of a space or of its attachments failed, by the code the server gives it.
  failures: {
    remote_unavailable: 'The repository could not be reached.',
    stalled: 'It made no progress in several attempts.',
    history_incomplete: 'Old versions of some files are not on the server and could not be fetched.',
    repo_in_use: 'Another space uses the repository.',
    forbidden: 'The person who started it no longer has permission to do so.',
    space_gone: 'The space was deleted or disabled.',
    space_changed: 'The space or its repository settings changed during the move.',
    remote_changed:
      'The new repository holds changes that the space does not have. They were kept. Check them before you delete that repository.',
    remote_refused: 'The repository refused the credential or the upload.',
    connection_refused: 'The platform refused the connection. Check the permissions of the account or the App.',
    connection_not_allowed: 'A rule of this server does not allow the move.',
    both_have_content: 'The space and the repository each have content of their own.',
    attachments_differ: 'Some attachments in the space and at the other location do not match.',
    attachment_too_large:
      'The attachment repository refused a file because of its size. The attachments are still on the server.',
    attachment_missing:
      'An attachment is missing or damaged on the server. Upload it again under the same name or remove it, then start the move again.',
    insufficient_storage: 'The server does not have enough room for the attachments. They stay where they are.',
    attachments_not_allowed: 'The organization does not allow the place where the attachments are kept.',
    attachments_unreachable: 'The attachments are in a repository that the space cannot read there.',
    conflict: 'It cannot be moved there now.',
    quota_exceeded: 'Moving it would exceed a quota.',
    space_full: 'The server does not have enough room for it.',
    rate_limited: 'The hourly limit on new repositories does not allow it.',
    move_cooldown: 'It was moved recently and cannot be moved again yet.',
    no_storage_target: 'The organization no longer has a storage target.',
    no_site_storage: 'The site no longer has a storage organization.',
    setting_restricted: 'The administrators no longer allow that place.',
    internal: 'The server could not complete the move.',
  },
  // The attachment a move failed for, after the reason.
  withFile: (reason: string, name: string, size: string) => `${reason} Attachment: ${name}${size ? ` (${size})` : ''}.`,
  ended: {
    interrupted: 'The server stopped during the move.',
    canceled: 'The move was canceled.',
    unsettled:
      'The space could not be returned to its previous repository. Until an administrator restarts the server, it may follow either one. Nothing is lost. Contact an administrator.',
    // It was on its way to the server, and the old connection could not be made again.
    unsent:
      'The space could not be connected to its repository again. Until an administrator restarts the server, the space is saved on this server only and nothing is sent to the repository. Nothing is lost. Contact an administrator.',
  },
  // How a connection or a move stands (components/settings/jobView).
  job: {
    waiting: (when: string) =>
      `The platform limits how often it may be used, or the repository could not be reached. It continues automatically at ${when}`,
    waitingSoon:
      'The platform limits how often it may be used, or the repository could not be reached. It continues automatically in a moment',
    inQueue: 'Queued',
    queued: 'Waiting for its turn. It starts automatically, and you can leave this page',
    queuedAgain: 'Waiting for its turn. It continues automatically, and you can leave this page',
    bytes: (done: string, total: string) => `${done} of ${total}`,
    connectSteps: {
      check: 'Checking the repository',
      history: 'Completing the history',
      upload: 'Uploading the history',
      confirm: 'Verifying the upload',
      switch: 'Switching over',
    },
    moveSteps: {
      history: 'Completing the history',
      create: 'Creating the repository',
      attachments: 'Copying the attachments',
      upload: 'Uploading the history',
      switch: 'Switching over',
      verify: 'Verifying the result',
    },
  },
  connect: {
    busy: 'The space is being connected to a repository. The location of its attachments cannot be changed until that ends.',
    moving: 'The space is being moved. The location of its attachments cannot be changed until that ends.',
    interrupted: 'The server stopped during the connection.',
    canceled: 'The connection was canceled.',
    noRight: 'The person who started this connection may no longer connect the space.',
    // What the person can do about a refusal.
    refused: {
      content:
        'The space and the repository each have content of their own. PetalBook does not merge the two histories. Use an empty repository, or create a new space and connect it to this repository.',
      credential:
        'The repository refused the credential or the upload. Check that the credential is valid and may write, and that no rule of the repository forbids it.',
      platform: 'The platform refused the connection. Check the permissions of the account or the App.',
      rule: 'A rule of this server does not allow this connection. Contact an administrator.',
    },
    // A retry that did not begin; what the server adds may be the text of Git or of the platform.
    notReached: 'The retry did not start: the repository or the platform could not be reached. Try again later.',
    again: 'Connect again',
    startedBy: (name: string) => `${name} started this connection, and only that person can retry it.`,
    enterToken: 'Enter the token',
    tokenTitle: 'The token is needed again',
    tokenBody:
      'The token of this connection is no longer kept. Enter it and connect again. Parts already uploaded are not uploaded again.',
  },
  // The attachments on the server stay there when a space goes to a repository and none is set up for them.
  stay: {
    connect: (files: number, size: string) =>
      `Pages go to the repository you connect. This space's ${files === 1 ? 'attachment' : `${files} attachments`} (${size}) ${files === 1 ? 'stays' : 'stay'} on the PetalBook server, and will move automatically once an attachment repository is connected.`,
    connectConfirm: 'Confirm and connect',
    move: (to: string, files: number, size: string) =>
      `Pages move to ${to}. This space's ${files === 1 ? 'attachment' : `${files} attachments`} (${size}) ${files === 1 ? 'stays' : 'stay'} on the PetalBook server, and will move automatically once an attachment repository is connected.`,
    moveTitle: (name: string) => `Move “${name}”?`,
    moveConfirm: 'Confirm and move',
    cancel: 'Cancel',
    planLine: (files: number, size: string) =>
      `${files === 1 ? '1 attachment' : `${files} attachments`} (${size}) kept on the PetalBook server`,
    planLineMove: (files: number, size: string) =>
      `${files === 1 ? '1 attachment' : `${files} attachments`} (${size}) moved with the space`,
    bulk: (spaces: number, files: number, size: string) =>
      `Pages move. The attachments of ${spaces === 1 ? '1 space' : `${spaces} spaces`} (${files === 1 ? '1 file' : `${files} files`}, ${size}) stay on the PetalBook server.`,
  },
  errors: {
    no_storage_target: 'The organization has no usable storage target. Ask its administrators to set one up.',
    no_site_storage: 'The site has no usable storage organization. Ask a site administrator to set one up.',
    setting_restricted: 'The administrators do not allow a space to be stored there.',
    space_full: 'The server does not have enough room for this space. Free some space, or choose another location.',
    quota_exceeded: 'Moving it would exceed a quota, so it was not moved.',
    busy: (why: string) => `This space cannot be moved right now${why ? `: ${why}` : ''}. Try again shortly.`,
    conflict: (why: string) => `This space cannot be moved there${why ? `: ${why}` : ''}.`,
    forbidden: "Only a space's owners and the organization's administrators can move it.",
    not_found: 'Space not found.',
  },
}
