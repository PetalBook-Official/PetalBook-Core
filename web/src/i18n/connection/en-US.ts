import type { ConnectionMessages } from '../connectionTypes.ts'

export const connectionEn: ConnectionMessages = {
  reach: {
    none: {
      title: 'PetalBook cannot be reached.',
      body: 'Check the network connection. Some networks, such as those in hotels, require you to sign in first.',
    },
    network: {
      title: 'PetalBook cannot be reached through this network.',
      body: 'The network may require you to sign in first.',
    },
    server: {
      title: 'PetalBook is temporarily unavailable.',
      body: 'It reconnects automatically.',
    },
  },
  label: {
    away: 'Not connected',
    unstable: 'The connection is unstable.',
    slow: 'Slow connection',
    loading: 'Loading is taking longer than usual.',
  },
  tryAgain: 'Try again',
  // The title and the sentence after it, as one text.
  whole: (title, body) => `${title} ${body}`,
  part: 'This part could not be loaded.',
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
