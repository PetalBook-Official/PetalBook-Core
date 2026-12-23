import type { ClientsMessages } from '../clientsTypes.ts'

export const clientsEn: ClientsMessages = {
  app: (system) => `PetalBook for ${system}`,
  desktopApp: 'PetalBook desktop app',
  browser: 'Browser',
  otherBrowser: 'Other browsers',
  unknown: 'Unknown client',
  allApps: 'All apps',
  allBrowsers: 'All browsers',
  request: {
    number: (n) => `Request number ${n}`,
    copy: 'Copy details',
    copied: 'Details copied',
    copyFailed: 'Could not copy. Note the request number instead.',
    fields: { number: 'Request number', time: 'Time', client: 'Client', build: 'Interface build', error: 'Error' },
  },
  devices: {
    title: 'Signed-in devices',
    help: 'The apps and browsers that are signed in to your account. For each one only the platform, the app version, when it signed in and when it was last used are kept.',
    current: 'This device',
    unknown: 'Unknown device',
    signedIn: 'Signed in',
    lastUsed: 'Last used',
    end: 'Sign out',
    endFor: (name) => `Sign out ${name}`,
    endTitle: (name) => `Sign out ${name}?`,
    endHelp: 'That device has to sign in again.',
    endThisHelp: 'This is the device you are using: you will be signed out at once.',
    endOthers: 'Sign out all other devices',
    endOthersTitle: 'Sign out all other devices?',
    endOthersHelp: (n) =>
      n === 1
        ? '1 other device has to sign in again. This one stays signed in.'
        : `${n} other devices have to sign in again. This one stays signed in.`,
    ended: 'The device was signed out',
    endedOthers: (n) => (n === 1 ? '1 device was signed out' : `${n} devices were signed out`),
    failed: 'Could not read the signed-in devices',
    endFailed: 'Could not sign that device out',
  },
}
