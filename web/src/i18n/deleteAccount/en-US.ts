import type { DeleteAccountMessages } from '../deleteAccountTypes.ts'

export const deleteAccountEn: DeleteAccountMessages = {
  title: 'Delete account',
  intro:
    'Deleting your account permanently deletes your personal space, the spaces only you are in and your account data. This cannot be undone.',
  grace: (days) => `You can have it deleted in ${days} days, and cancel by signing in before then, or delete it now.`,
  exportHelp: 'Before deleting, consider downloading your account data and exports of your spaces.',
  exportFirst: 'Export my data first',
  open: 'Delete account',
  loadFailed: 'The account deletion details could not be loaded',
  blockedTitle: 'The account cannot be deleted yet',
  blockers: {
    last_admin: 'You are the last site administrator. Make another person a site administrator first.',
    last_org_admin:
      'You are the only administrator of these organizations, which have other members. Make another member an administrator, or remove the other members, first.',
    needs_heir:
      'You are the only owner of these shared spaces, and no other member can take them over. Make another member an owner or an editor, or remove the other members, first.',
  },
  toUsers: 'Go to People',
  orgMembers: (name) => `Manage the members of ${name}`,
  spaceMembers: (name) => `Manage the members of ${name}`,
  dialogTitle: (username) => `Delete the account ${username}?`,
  deleteHeading: 'Spaces to be deleted',
  personal: 'Personal space',
  transferHeading: 'Spaces to be handed over',
  transferTo: (username) => `to ${username}`,
  leaveHeading: 'Spaces you will leave',
  revokeHeading: 'What stops working',
  revoke: {
    tokens: (n) => (n === 1 ? '1 API token' : `${n} API tokens`),
    grants: (n) => (n === 1 ? '1 connected application' : `${n} connected applications`),
    passkeys: (n) => (n === 1 ? '1 passkey' : `${n} passkeys`),
    identities: (n) => (n === 1 ? '1 linked sign-in' : `${n} linked sign-ins`),
    sessions: (n) => (n === 1 ? '1 session' : `${n} sessions`),
  },
  revokeNone: 'Nothing',
  connections: (names) => `Repository connections: ${names}`,
  groups: (n) => (n === 1 ? 'You will leave 1 group' : `You will leave ${n} groups`),
  kept: 'Pages you edited in other spaces, and their history, are kept.',
  modeLabel: 'When',
  scheduled: (days) => `Delete in ${days} days`,
  scheduledHelp: (days) =>
    `You are signed out on every device at once, and your API tokens and connected applications are revoked. Signing in within ${days} days cancels the deletion.`,
  now: 'Delete now',
  nowHelp: 'You are signed out on every device at once, and the deletion starts. It cannot be canceled.',
  typeLabel: 'Type your username to confirm',
  verifyNote: 'You may be asked to verify your identity again before continuing.',
  confirm: 'Delete account',
  cancel: 'Cancel',
  doneScheduled: (when) => `Your account will be deleted on ${when}. Sign in before then to cancel.`,
  doneNow: 'Your account is being deleted.',
  failed: 'The account could not be deleted',
  dueMark: 'Deletion scheduled',
  dueTitle: (when) => `The person asked for their account to be deleted. It will be deleted on ${when}.`,
  dueTitleApple: (when) =>
    `Sign in with Apple, the only way to sign in to this account, was ended. The account will be deleted on ${when}.`,
  page: {
    title: 'Delete your PetalBook account',
    intro: 'You can delete your account and its data yourself, with or without the app.',
    stepsTitle: 'How to delete it',
    stepSignIn: 'Sign in to your PetalBook account.',
    stepOpen: (settings, profile, open) => `Open ${settings}, then ${profile}, and choose “${open}”.`,
    stepConfirm: 'Choose when it happens, and confirm.',
    dataTitle: 'What is deleted and what is kept',
    records:
      'Security records, such as sign-ins, and backups may keep some of it after the deletion. How long is set by this site.',
    periods: 'The periods are stated in the privacy policy:',
    apple: (days) =>
      `If you sign in with Apple, you can also stop using it for PetalBook in your Apple Account settings. If your account has no password, passkey, other linked sign-in or email address of your own, it is then deleted after ${days} days, unless you sign in with Apple again before then.`,
    cannot: (contact) =>
      contact
        ? 'If you cannot sign in, ask for the deletion at the contact address below.'
        : 'If you cannot sign in, ask your site administrator to delete the account.',
    signIn: 'Sign in to delete',
    go: 'Go to Delete account',
  },
}
