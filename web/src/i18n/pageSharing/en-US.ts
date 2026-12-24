import type { PageSharingMessages } from '../pageSharingTypes.ts'

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`)

export const pageSharingEn: PageSharingMessages = {
  // The Share dialog of one page.
  who: {
    members: 'Only people with access',
    organization: (org) => `Everyone in ${org}`,
    signedIn: 'Anyone signed in with the link',
    anyone: 'Anyone with the link',
  },
  about: {
    members: 'Only members of the space can open it.',
    organization: (org) => `Everyone in ${org} can open it by its address.`,
    signedIn: (org) => `Accounts on this server that have the link, and everyone in ${org}.`,
    signedInNoOrg: 'Accounts on this server that have the link.',
    anyone: 'No sign-in needed.',
  },
  // In the menu of who.
  signedInAbout: 'Needs an account on this server.',
  linkSteps: 'Only people who manage this space can choose this.',
  openToo: (space, org) =>
    `The space “${space}” is open to everyone in ${org} (can read). This page can be opened by them too.`,
  narrowOnly:
    'You are not a member of this space, so you can only reduce this access. To widen it, take the space over first.',
  takenDown: 'An administrator took down what this space publishes. Links do not work until that is lifted.',
  readOnly: 'You can see who has access. People who manage the members of this space can change it.',
  loadFailed: 'The access could not be loaded.',
  saveFailed: 'The general access could not be changed',
  saved: 'General access changed',
  closed: 'Only members of the space can open this page now',
  ownSpace: (space) => `Members of the space “${space}”`,

  // The link.
  link: 'Link',
  renew: 'Replace link',
  renewed: 'Link replaced',
  renewFailed: 'The link could not be replaced',
  ends: 'Ends',
  endsNever: 'Never',
  endsOn: (date) => `Ends on ${date}`,
  endedOn: (date) => `Ended on ${date}`,
  ends7: 'In 7 days',
  ends30: 'In 30 days',
  endsPick: 'Choose a date…',
  endDate: 'End date',
  endsSet: 'End date changed',
  endsFailed: 'The end date could not be changed',
  endPast: 'Choose today or a later day.',
  set: 'Set',
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  copyFailed: 'The link could not be copied. Try again.',
  done: 'Done',

  // The public site.
  site: 'Also show on the space’s public site',
  siteAddress: 'Public address',

  // Who opened it.
  opened: (n) =>
    `${n >= 1000 ? 'Over 1,000 people have' : n === 1 ? '1 person has' : `${people(n)} have`} opened it through the link`,
  openedNone: 'Who opened it',
  openedTitle: 'Opened through the link',
  openedEmpty: 'Nobody has opened it through the link yet.',
  openedFailed: 'The list could not be loaded.',
  openedOn: (date) => `Opened on ${date}`,
  block: 'Block',
  unblock: 'Unblock',
  blocked: 'Blocked',
  blockNamed: (name) => `Block ${name}`,
  unblockNamed: (name) => `Unblock ${name}`,
  blockedNow: (name) => `${name} is blocked`,
  unblocked: (name) => `${name} is no longer blocked`,
  blockFailed: 'That could not be done',
  showMore: 'Show more',
  blockTitle: (name) => `Block ${name}?`,
  blockText:
    'They will not be able to open this page by any link of it. Access they have as a member of the space or the organization stays.',
  blockAnyone: 'Without signing in, they can still read this page. Replace the link to prevent that.',
  replaceLink: 'Replace link…',

  // Before it becomes wider.
  ask: {
    organization: {
      title: (org) => `Share with everyone in ${org}?`,
      text: (org) => `Everyone in ${org} can read this page and the files it uses, by its address.`,
      confirm: 'Share',
    },
    signedIn: {
      title: 'Share with anyone who has the link?',
      text: 'Any account on this server that has the link can read this page and the files it uses. The link can be passed on.',
      confirm: 'Turn on link',
    },
    anyone: {
      title: 'Share without sign-in?',
      text: 'Anyone who has the link can read this page and the files it uses, without signing in. The link can be passed on.',
      confirm: 'Turn on link',
    },
    everyone: (org) => `Everyone in ${org} can open it too.`,
    site: {
      title: 'Show on the public site?',
      text: 'The page appears in the list of the public site. Search engines may find it if the site allows that.',
      confirm: 'Show',
    },
    renew: {
      title: 'Replace the link?',
      text: (n) =>
        n > 0
          ? `The current link stops working, also for the ${people(n)} who opened it.`
          : 'The current link stops working.',
      confirm: 'Replace',
    },
    revive: { title: 'Turn the link on again?', confirm: 'Turn on link' },
  },
  back: 'Back',

  // A page opened by its link, or shown on its own.
  reader: {
    signIn: 'Sign in',
    openApp: 'Open PetalBook',
    untitled: 'Untitled page',
    updated: (date) => `Updated ${date}`,
    noted: 'People who manage the sharing of this page can see that you opened it.',
    opening: 'Opening…',
    signInTitle: 'Sign in to open this page',
    signInText: 'This page is shared with people who are signed in.',
    finishTitle: 'Finish signing in to open this page',
    finishText: 'Your account has one more step to complete.',
    finish: 'Continue',
    againTitle: 'Open the link again',
    againText: 'Open the link again to continue.',
    deadTitle: 'This link does not work',
    deadText: 'It may have ended or been replaced. Ask the person who sent it.',
    busyTitle: 'Too many tries',
    busyText: (seconds) =>
      seconds > 0 ? `Try again in ${seconds === 1 ? '1 second' : `${seconds} seconds`}.` : 'Try again.',
    retry: 'Try again',
    unreachable: 'The page could not be opened.',
    goneTitle: 'This page can no longer be opened',
    goneText: 'It was deleted, its link was turned off, or its sharing was changed.',
    proofTitle: (org) => `${org} needs to verify you`,
    proofText: 'Complete the sign-in your organization asks for, then open the page again.',
    noTitle: 'Page not available',
    content: 'Page text',
    home: 'Go to the start page',
  },

  // "Shared with me".
  shared: {
    title: 'Shared with me',
    about: 'Pages you opened by a link and can still read.',
    empty: 'Nothing is shared with you yet. A page you open by its link appears here.',
    failed: 'The pages shared with you could not be loaded.',
    moreFailed: 'More pages could not be loaded.',
    search: 'Search by title',
    noMatch: 'No pages match.',
    opened: (date) => `Opened ${date}`,
    canRead: 'Can read',
    remove: 'Remove from my list',
    removeNamed: (title) => `Remove “${title}” from my list`,
    removeTitle: 'Remove from your list?',
    removeText: (title) => `“${title}” will be removed from your list. Opening its link again brings it back.`,
    removeConfirm: 'Remove',
    removed: (title) => `“${title}” removed`,
    removeFailed: 'The page could not be removed',
  },

  // The plan of taking a person out of an organization.
  openedByLink: {
    title: (self, n) => `${self ? 'You' : 'They'} opened ${n === 1 ? '1 page' : `${n} pages`} through a link`,
    text: (self) =>
      self
        ? 'The page addresses stop working for you at once, but you may still have the links.'
        : 'The page addresses stop working for them at once, but they may still have the links. Replace the links where that matters.',
    hidden: 'A page you cannot read',
    more: (n) => (n === 1 ? '1 more page' : `${n} more pages`),
  },
}
