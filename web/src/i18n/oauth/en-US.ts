import type { OAuthMessages } from '../oauthTypes.ts'

export const oauthEn: OAuthMessages = {
  consent: {
    title: 'Allow a connection',
    titleFor: (name: string) => `Allow “${name}” to connect?`,
    intro:
      'This app wants to read and write your spaces as you. It gets only the spaces and the access you choose below, and it can never manage members or a space’s settings.',
    signedInAs: (name: string) => `Signed in as ${name}`,
    loading: 'Reading the request…',
    loadFailed: 'Could not read this request',
    expired:
      'This request has expired, was decided already, or is not yours. Go back to the app and start connecting again.',
    asking: 'The app asking',
    nameLabel: 'The name it gives itself',
    nameNote: 'The app says this itself and it is not checked; the address below is what to go by.',
    clientLabel: 'The app’s address',
    redirectLabel: 'After you decide, you go back to',
    redirectHelp: (host: string) =>
      `You will be sent to ${host}, with the authorization code. If you do not know this address, do not allow.`,
    punycode:
      'Part of this address starts with xn--, which may be shown as letters that look like another site’s. Be extra careful.',
    access: 'Access',
    accessNames: { read: 'Read only', write: 'Read and write' },
    accessHelp: 'Read only can look; read and write can also create, change and move pages.',
    readOnlyAsked: 'This app asks for read access only.',
    readOnlyAccount: 'Your role reads what is shared with you, so an app can only read.',
    tenant: 'Connect to which organization',
    tenantHelp: 'The connection works only in the organization you pick and never sees your spaces in another.',
    tenantHome: 'Personal',
    tenantOff: (reason: string) => ` (${reason})`,
    spaces: 'Spaces it may use',
    spacesHelp: 'The app works only in the spaces ticked, and never beyond what you can do there now.',
    noSpaces: 'You are not in any space yet, so there is nothing to give it.',
    noExport: 'Not available: you may not export this space.',
    noneExport: 'You may not export any space here, so there is nothing to give it.',
    notExportable: (name: string) => `You may not export “${name}”, so an app cannot be given it.`,
    spaceRequired: 'Tick at least one space',
    allow: 'Allow',
    deny: 'Deny',
    allowing: 'Allowing…',
    denying: 'Denying…',
    going: 'Going back to the app…',
    failed: 'Could not send your decision',
    manage: 'You can see it later, and disconnect it, under Settings → Third-party apps and tokens.',
  },
}
