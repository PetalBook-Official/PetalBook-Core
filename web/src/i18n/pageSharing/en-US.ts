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
    members: 'Only members of the space and people added here can open it.',
    organization: (org) => `Everyone in ${org} can open it by its address.`,
    signedIn: (org) => `Any account on this server is enough. Everyone in ${org} can open it too.`,
    signedInNoOrg: 'Any account on this server is enough.',
    anyone: 'No sign-in needed.',
  },
  // In the menu of who.
  aboutEdit: {
    organization: (org) => `Everyone in ${org} can open and edit it by its address.`,
    signedIn: (org) => `They can edit with any account on this server. So can everyone in ${org}.`,
    signedInNoOrg: 'They can edit with any account on this server.',
    anyone: 'The text can be edited without signing in.',
  },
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
  closed: 'Only members of the space and people added here can open this page now',
  ownSpace: (space) => `Members of the space “${space}”`,

  // The people added by name, and the addresses that were invited.
  people: {
    add: 'Add people',
    addTitle: 'Add people',
    find: 'Add people by name, email, or username',
    findHelp: 'Find people in the organization by name. For anyone else, enter the full email address or @username.',
    findHelpNoOrg: 'Enter the full email address or @username.',
    noneFound: 'Nobody matches. Enter the full email address or @username.',
    noOutside: 'The administrator does not allow sharing with people outside the organization.',
    findFailed: 'The search failed. Try again.',
    tooMany: 'You looked up or added many people in a short time. Try again later.',
    chosen: 'People chosen',
    unchoose: (name) => `Remove ${name} from the choice`,
    max: (n) => `You can add at most ${n} people at a time.`,
    invite: (email) => `Invite ${email}`,
    inviteAbout: 'They have access once they accept.',
    access: 'Access',
    share: 'Share',
    outsideNote: (names, org) => `${names} is not in ${org}.`,
    outsideMany: (n, org) => `${n} of them are not in ${org}.`,
    outsideNoEdit: 'The administrator does not allow people outside the organization to edit. They can only read.',
    mailed: 'Invited addresses get an email. They can accept once the address is verified.',
    notMailed:
      'This server sends no email. Send them the address of the page; they can accept once their email address is verified.',
    noAccounts: 'This server takes no registrations. Only people with an account can accept.',
    added: (n) => (n === 1 ? 'Shared' : `Shared with ${n} people`),
    failed: 'The page could not be shared',
    notFound: (name) => `${name} cannot be added: there is no such person, or the account cannot be used.`,
    limit: (max) => `A page can be shared with at most ${max} people.`,
    restricted: 'The administrator does not allow this access.',
    outside: (org) => (org ? `Outside ${org}` : ''),
    accessOf: (name) => `Access of ${name}`,
    onlyRead: 'Can only read now',
    noAccess: 'No access now',
    remove: 'Remove access',
    removeAsk: 'Remove access…',
    removeTitle: (name) => `Remove the access of ${name}?`,
    removeText:
      'They lose the access they have by name at once. Access through the space, the organization or a link stays.',
    removed: (name) => `${name} removed`,
    changed: 'Access changed',
    changeFailed: 'The access could not be changed',
    waiting: 'Invited. Not opened yet.',
    ended: 'The invitation has ended.',
    resend: 'Send again',
    resent: 'Invitation sent again',
    resendLater: 'The invitation was sent a moment ago. Try again later.',
    withdraw: 'Withdraw invitation',
    withdrawn: 'Invitation withdrawn',
    search: 'Find people',
    noMatch: 'Nobody matches.',
    showAll: (n) => `Show all ${n}`,
  },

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
  addNamed: (name) => `Add ${name} by name`,
  addAs: 'Add by name',
  blockTitle: (name) => `Block ${name}?`,
  blockText:
    'They will not be able to open this page by any link of it. Access they have as a member of the space or the organization stays.',
  blockAnyone: 'Without signing in, they can still read this page. Replace the link to prevent that.',
  replaceLink: 'Replace link',

  // Before it becomes wider.
  ask: {
    organization: {
      title: (org) => `Share with everyone in ${org}?`,
      text: (org) => `Everyone in ${org} can read this page and the files it uses, by its address.`,
      confirm: 'Share',
    },
    signedIn: {
      title: 'Share with anyone signed in with the link?',
      text: 'Anyone signed in with the link can read this page and the files it uses. Any account on this server is enough. The link can be passed on.',
      confirm: 'Turn on link',
    },
    anyone: {
      title: 'Share without sign-in?',
      text: 'Anyone with the link can read this page and the files it uses, without signing in. The link can be passed on.',
      confirm: 'Turn on link',
    },
    organizationEdit: {
      title: (org) => `Let everyone in ${org} edit?`,
      text: (org) => `Everyone in ${org} can read and change this page, by its address.`,
    },
    signedInEdit: {
      title: 'Let anyone signed in with the link edit?',
      text: 'Anyone signed in with the link can read and change this page. Any account on this server is enough. The link can be passed on.',
    },
    anyoneEdit: {
      title: 'Let anyone edit without signing in?',
      text: 'Anyone with the link can read this page and the files it uses, and change its text, without signing in. The link can be passed on.',
    },
    allow: 'Allow',
    everyoneEdit: (org) => `So can everyone in ${org}.`,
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
    open: 'Open',
    viewOnly: 'View only',
    untitled: 'Untitled page',
    updated: (date) => `Updated ${date}`,
    noted: 'People who manage the sharing of this page can see that you opened it.',
    opening: 'Opening…',
    signInTitle: 'Sign in to open this link',
    signInText: 'This link is for people who are signed in.',
    finishTitle: 'Finish signing in to open this link',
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
    saveToInbox: 'Save to my inbox',
    lostPicture: (alt: string) => `(picture no longer available${alt ? `: ${alt}` : ''})`,
    goneTitle: 'This page can no longer be opened',
    goneText: 'It was deleted, its link was turned off, or its sharing was changed.',
    proofTitle: (org) => `${org} needs to verify you`,
    proofText: 'Complete the sign-in your organization asks for, then open the page again.',
    noTitle: 'Page not available',
    noCopies: 'This page cannot be printed or exported.',
    content: 'Page text',
    home: 'Go to the start page',
    invitedTitle: (by) => (by ? `${by} shared a page with you` : 'New page shared with you'),
    invitedText: (email, edit) =>
      `The invitation was sent to ${email}. Once you accept, you can ${edit ? 'read and edit' : 'read'} the page, and the person who shared it sees your name and username.`,
    accept: 'Accept',
    decline: 'Not wanted',
    declined: 'Invitation dismissed',
    noInvitationTitle: 'No invitation for this account',
    noInvitationText:
      'Sign in with the email address that was invited, or add and verify it in the account settings. The invitation may also have been withdrawn or have ended.',
    toAccount: 'Account settings',
    answerFailed: 'That could not be done',
  },

  // Editing a page that is shared.
  editing: {
    hiddenLink: 'Leads to something outside this page',
    lostText: 'Some of your text was not saved. You can copy it and keep it elsewhere.',
    toRead: 'You can only read this page now.',
    toReadText: 'You can only read this page now. Text that was not saved can be copied.',
    quota: 'The storage is almost full, so this page can only be read for now.',
    whole: 'This page has content that cannot be shown completely, so it can only be read.',
    limit: 'Too many changes in a short time. The text is kept and will be saved later.',
    reference:
      'The text refers to something that is not in this page and cannot be saved. Remove the link or file you pasted.',
    titleFixed: 'Only people added by name can change the title',
  },

  // "Shared with me".
  shared: {
    title: 'Shared with me',
    about: 'Pages people shared with you, and pages and spaces you opened by a link.',
    empty:
      'Nothing is shared with you yet. Pages people share with you, and pages and spaces you open by a link, appear here.',
    failed: 'What is shared with you could not be loaded.',
    moreFailed: 'More could not be loaded.',
    search: 'Search by title',
    noMatch: 'Nothing matches.',
    space: 'Space',
    opened: (date) => `Opened ${date}`,
    canRead: 'Can read',
    canEdit: 'Can edit',
    by: (name, date) => `Shared by ${name} on ${date}`,
    invitations: 'Invitations',
    pages: 'Pages and spaces',
    invitedBy: (name) => (name ? `${name} shared a page with you` : 'New page shared with you'),
    sentTo: (email) => `Sent to ${email}`,
    accept: 'Accept',
    decline: 'Not wanted',
    accepted: 'The page is in your list now',
    showAll: (n) => `Show all ${n}`,
    leaveText: (title) =>
      `“${title}” will be removed from your list, and you will no longer be able to open it. To get it back, ask the person who shared it.`,
    remove: 'Remove from my list',
    removeNamed: (title) => `Remove “${title}” from my list`,
    removeTitle: 'Remove from your list?',
    removeText: (title) => `“${title}” will be removed from your list. Opening its link again brings it back.`,
    removeSpaceText: (title) =>
      `The space “${title}” will be removed from your list, and you will no longer be able to open it. Opening its link again brings it back.`,
    removeConfirm: 'Remove',
    removed: (title) => `“${title}” removed`,
    removeFailed: 'The page could not be removed',
  },

  // The plan of taking a person out of an organization.
  openedByLink: {
    title: (self, n) => `${self ? 'You' : 'They'} opened ${n === 1 ? '1 item' : `${n} items`} through a link`,
    text: (self) =>
      self
        ? 'These addresses stop working for you at once, but you may still have the links.'
        : 'These addresses stop working for them at once, but they may still have the links. Replace the links where that matters.',
    hidden: 'A page you cannot read',
    space: 'The whole space',
    more: (n) => (n === 1 ? '1 more' : `${n} more`),
  },
}
