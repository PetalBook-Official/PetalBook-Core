import type { ConnectionMessages } from '../connectionTypes.ts'

export const connectionEn: ConnectionMessages = {
  reach: {
    offline: {
      title: 'You are offline',
      body: 'Check the network connection. The app keeps trying.',
    },
    none: {
      title: 'PetalBook cannot be reached',
      body: 'Check your network, VPN or proxy. The app keeps trying.',
    },
    network: {
      title: 'PetalBook cannot be reached through this network',
      body: "The network may require you to sign in, or it intercepts the connection. Complete the network's sign-in, or use another network.",
    },
    server: {
      title: 'PetalBook is temporarily unavailable',
      body: 'The app keeps trying.',
    },
  },
  notKept: 'This page is not kept on this device. It opens by itself when the connection returns.',
  screen: 'Check the network connection. It opens by itself when the connection returns.',
  label: {
    away: 'Not connected',
    unstable: 'The connection is unstable.',
    slow: 'Slow connection',
    loading: 'Loading is taking longer than usual.',
  },
  bar: {
    region: 'Connection',
    reason: {
      offline: 'This device has no network',
      network: 'This network may require you to sign in',
      server: 'PetalBook is temporarily unavailable',
    },
    kept: 'What you wrote is kept on this device and will be sent when the connection is back.',
    keptBrief: 'Your text is kept on this device and sent later.',
    keptShort: 'Your text is kept',
    trying: 'Trying again',
    still: 'Still not connected',
    back: 'Connected again',
  },
  under: {
    page: { title: 'This page cannot be opened right now', body: 'It opens by itself when the connection returns.' },
    part: { title: 'This cannot be loaded right now', body: 'The app keeps trying to connect.' },
  },
  kept: {
    at: (when) => `This is the version from ${when} on this device.`,
    asking: 'Updating…',
    later: 'You can edit it when the connection returns.',
  },
  tryAgain: 'Try again',
  // The title and the sentence after it, as one text.
  whole: (title, body) => `${title}. ${body}`,
  part: 'This part could not be loaded.',
  unread: {
    title: 'Not connected. This page cannot be opened right now',
    kept: 'What you wrote is kept on this device.',
    asking: 'Waiting for the server to answer…',
    back: 'Connected again',
    open: 'Open the page',
  },
  write: {
    notSent: 'Not connected. The change was not made.',
    unknown: 'It could not be confirmed that the change was made. Try again.',
    unknownCheck: 'It could not be confirmed that the change was made. Check the result before you try again.',
  },
  signIn: {
    again: 'Sign-in was not completed. Try again.',
    code: 'Sign-in was not completed. Request a new code.',
  },
}
