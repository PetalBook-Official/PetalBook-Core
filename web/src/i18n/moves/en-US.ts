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
  },
  planWillNot: 'These cannot move now and will be skipped',
  planLine: (from: string, to: string) => `${from} → ${to}`,
  offer: {
    title: 'Where it is stored',
    text: (to: string) => `This space can move to ${to}`,
    help: (from: string, to: string) =>
      `It is ${from} now, and the organization stores new spaces ${to}. A move leaves the old repositories unchanged, and pages, drafts, links, and favorites stay as they are.`,
    move: 'Move',
    moveTo: (to: string) => `Move to ${to}`,
    ownNext: 'To follow a remote of your own, connect your repository below. Nothing moves until you do.',
    moving: 'Moving; saving pauses briefly at the end',
    step: (done: number, total: number) => `Step ${done} of ${total}`,
    progressLabel: 'Progress of the move',
    done: 'The move is done',
    failed: (why: string) =>
      why
        ? `The move did not finish: ${why}. The space is where it was.`
        : 'The move did not finish. The space is where it was.',
    interrupted: 'The server stopped and the move did not finish. The space is where it was.',
    canceled: 'The move was canceled. The space is where it was.',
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
