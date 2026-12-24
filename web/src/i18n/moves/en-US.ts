// Moving spaces between storage modes (3.6): the list of what is to move in the administration, and the offer in a
// space's own settings.

import type { MovesMessages } from '../movesTypes.ts'

export const movesEn: MovesMessages = {
  title: 'To move',
  intro:
    "New spaces are stored according to the organization's current rules; existing spaces are not moved automatically. Move them here when needed. A move leaves the old repositories unchanged, and pages, drafts, links, and favorites stay as they are.",
  loadFailed: 'Could not load the spaces to move',
  empty: 'Nothing to move: every space is where new spaces are stored.',
  effective: (where: string) => `New spaces are stored ${where}`,
  unusable:
    "The target is not usable yet: the organization's storage target is missing or not working. Set it up under Storage target first; nothing can be moved until then.",
  where: {
    server: 'on this server',
    own: 'on a remote of their own',
    tenant: "at the organization's own storage",
    site: "in the site's storage",
  },
  to: {
    server: 'this server',
    own: 'a remote of your own',
    tenant: "the organization's storage",
    site: 'Site storage',
  },
  nowAt: 'Now',
  goesTo: 'Moves to',
  row: (from: string, to: string) => `Now ${from} → moves to ${to}`,
  move: 'Move',
  moveFor: (name: string) => `Move “${name}”`,
  moveAll: 'Move all',
  moveShown: (n: number) => `Move the ${n} shown`,
  moveAllNote: (n: number) => `${n} spaces`,
  loadMore: 'Show more',
  disabledSpace: 'Disabled, cannot be moved',
  ownByOwner: "To follow a remote of their own, the space's owner connects it in the space's settings.",
  moving: 'Moving…',
  started: 'The move has started',
  moveFailed: 'Could not start the move',
  bulkLabel: 'Move',
  blockers: {
    busy: 'It is being moved, or another job is changing where it is kept.',
    conflict: 'It cannot be moved there now.',
    no_storage_target: 'The organization has no usable storage target.',
    no_site_storage: 'The site has no usable storage organization.',
    setting_restricted: 'The administrators do not allow that place.',
    space_full: 'The server does not have enough room for it.',
    quota_exceeded: 'Moving it would exceed a quota.',
    forbidden: 'You do not have permission to move it.',
    not_found: 'Space not found.',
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
  offer: {
    title: 'Where it is stored',
    text: (to: string) => `This space can move to ${to}`,
    help: (from: string, to: string) =>
      `It is ${from} now, and the organization stores new spaces ${to}. A move leaves the old repositories unchanged, and pages, drafts, links, and favorites stay as they are.`,
    cooldown: (when: string) => `This space was moved recently. It may be moved again after ${when}.`,
    move: 'Move',
    moveTo: (to: string) => `Move to ${to}`,
    ownNext: 'To follow a remote of your own, connect your repository below. Nothing moves until you do.',
    moving: 'Moving',
    leave: 'You may close this page. The move continues on the server. Saving pauses briefly at the end.',
    step: (done: number, total: number) => `${done} of ${total} steps done`,
    progressLabel: 'Progress of the move',
    done: 'The move is done',
    failed: 'The move did not finish. The space is where it was.',
    failedWhy: (why: string) => `The move did not finish. The space is where it was. ${why}`,
    unsettled:
      'The move did not finish, and the space could not be returned to its previous repository. Until an administrator restarts the server, it may follow either one. Nothing is lost. Contact an administrator.',
    // It was on its way to the server, and the old connection could not be made again.
    unsent:
      'The move did not finish, and the space could not be connected to its repository again. Until an administrator restarts the server, the space is saved on this server only and nothing is sent to the repository. Nothing is lost. Contact an administrator.',
    endedAt: (when: string) => `Ended ${when}`,
    interrupted: 'The server stopped and the move did not finish. The space is where it was.',
    canceled: 'The move was canceled. The space is where it was.',
  },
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
  // How a connection or a move stands (components/settings/JobSteps).
  job: {
    started: (when: string) => `Started ${when}`,
    waiting: (when: string) => `Waiting. It continues automatically at ${when}.`,
    waitingSoon: 'Waiting. It continues automatically in a moment.',
    waitingWhy: 'The platform limits how often it may be used, or the repository could not be reached.',
    inQueue: 'Queued',
    queued: 'Waiting for its turn. It starts automatically.',
    queuedAgain: 'Waiting for its turn. It continues automatically.',
    parts: (done: number, total: number) => `Part ${done} of ${total} uploaded`,
    bytes: (done: string, total: string) => `${done} of ${total}`,
    connectSteps: {
      check: 'Checking the repository',
      history: 'Completing the history of the space',
      upload: 'Uploading the history',
      confirm: 'Verifying what was uploaded',
      switch: 'Switching the space to the repository',
    },
    moveSteps: {
      history: 'Completing the history of the space',
      create: 'Creating the repository',
      attachments: 'Copying the attachments',
      upload: 'Uploading the history',
      switch: 'Switching over; saving pauses briefly',
      verify: 'Verifying the result',
    },
  },
  connect: {
    progressLabel: 'Progress of the connection',
    connecting: 'Connecting',
    leave: 'You may close this page. The connection continues on the server.',
    busy: 'The space is being connected to a repository. Its storage settings cannot be changed until that ends.',
    moving: 'The space is being moved. The repository settings cannot be changed until the move ends.',
    failedTitle: 'The space was not connected',
    interrupted: 'The connection was interrupted. Nothing in the space was changed.',
    canceled: 'The connection was canceled. Nothing in the space was changed.',
    noRight: 'The person who started this connection may no longer connect the space.',
    // What the person can do about a refusal.
    refused: {
      content:
        'The space and the repository each have content of their own. PetalBook does not merge the two histories. Create a new space and connect it to this repository, or use an empty repository.',
      credential:
        'The repository refused the credential or the upload. Check that the credential is valid and may write, and that no rule of the repository forbids it, then connect again.',
      platform:
        'The platform refused the connection. Check the permissions of the account or the App, then connect again.',
      rule: 'A rule of this server does not allow this connection. Contact an administrator.',
    },
    retry: 'Retry',
    retrying: 'Retrying…',
    // A retry that did not begin; what the server adds may be the text of Git or of the platform.
    notReached: 'The retry did not start: the repository or the platform could not be reached. Try again later.',
    dismiss: 'Dismiss',
    kept: 'The space still follows the repository shown below.',
    again: 'Correct the settings below and connect again.',
    // For a failure that no setting caused.
    anew: 'You may connect again below.',
    startedBy: (name: string) =>
      `${name} started this connection, and only that person can retry it. You may connect again below.`,
    tokenTitle: 'The token is needed again',
    tokenBody:
      'The token of this connection is no longer kept. Enter it below and connect again. Parts already uploaded are not uploaded again.',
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
