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
  // The server no longer talks to this version of the app (lib/appTooOld): the bar at the top, and a page kept here.
  old: {
    title: 'This app is out of date. Update it',
    kept: 'What you wrote is kept on this device and is sent after the update.',
    // With the title and a button it has two lines of 320 px.
    keptBrief: 'Your text is kept and sent later.',
    keptShort: 'Your text is kept on this device',
    later: 'You can edit it after you update the app.',
    // Opens the app's page in its store.
    update: 'Update',
    updateFailed: 'Could not open the app store. Update this app in the store.',
    // Only the interface in the app is too old: the app gets it by itself, and uses it from its next start.
    interface: {
      title: 'The app is out of date. Restart to update',
      later: 'You can edit it after restarting the app.',
    },
  },
  // A newer version made the page that is open (lib/newerPage). With a button it has two lines of 320 px, `short` one.
  newer: {
    update: 'This page was made by a newer version of the app. It can only be viewed until you update.',
    updateBrief: 'Made by a newer version. Update to edit it.',
    view: 'Made by a newer version. It can be viewed but not changed.',
    short: 'This page can only be viewed',
    kept: 'Made by a newer version, so it can only be viewed here. Your unsaved text is kept.',
    keptBrief: 'Made by a newer version. Your unsaved text is kept.',
    keptShort: 'Your unsaved text is kept',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'It could not be copied.',
  },
  tryAgain: 'Try again',
  // Starts what of the app has stopped.
  restart: 'Restart',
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
  fileHeld:
    'A file on this page was not accepted, so the page cannot be saved. The text is kept on this device. Remove the file to save the page.',
  signIn: {
    again: 'Sign-in was not completed. Try again.',
    code: 'Sign-in was not completed. Request a new code.',
  },
  // On this computer's own pages (lib/place). A part named here takes the place of the whole part above.
  engine: {
    kept: 'What you wrote is kept on this device and will be saved when PetalBook responds again.',
    keptBrief: 'Your text is kept on this device.',
    keptShort: 'Your text is kept',
  },
  local: {
    reach: {
      offline: { title: 'PetalBook is not responding', body: 'The app keeps trying. If this goes on, restart it.' },
      none: { title: 'PetalBook is not responding', body: 'The app keeps trying. If this goes on, restart it.' },
      network: { title: 'PetalBook is not responding', body: 'The app keeps trying. If this goes on, restart it.' },
      server: { title: 'PetalBook is not responding', body: 'The app keeps trying. If this goes on, restart it.' },
    },
    notKept: 'This page cannot be shown right now. It opens by itself when PetalBook responds again.',
    screen: 'It opens by itself when PetalBook responds again.',
    label: {
      away: 'PetalBook is not responding',
      unstable: 'PetalBook does not always respond.',
      slow: 'PetalBook is responding slowly',
      loading: 'Loading is taking longer than usual.',
    },
    bar: {
      region: 'Status',
      reason: { offline: '', network: '', server: '' },
      kept: 'What you wrote is kept on this computer and will be saved when PetalBook responds again.',
      keptBrief: 'Your text is kept on this computer and saved later.',
      keptShort: 'Your text is kept',
      trying: 'Trying again',
      still: 'Still not responding',
      back: 'PetalBook is responding again',
    },
    under: {
      page: {
        title: 'This page cannot be opened right now',
        body: 'It opens by itself when PetalBook responds again.',
      },
      part: { title: 'This cannot be loaded right now', body: 'The app keeps trying.' },
    },
    kept: {
      at: (when) => `This is the version from ${when}.`,
      asking: 'Updating…',
      later: 'You can edit it when PetalBook responds again.',
    },
    unread: {
      title: 'PetalBook is not responding. This page cannot be opened right now',
      kept: 'What you wrote is kept on this computer.',
      asking: 'Waiting for PetalBook to respond…',
      back: 'PetalBook is responding again',
      open: 'Open the page',
    },
    write: {
      notSent: 'PetalBook is not responding. The change was not made.',
      unknown: 'It could not be confirmed that the change was made. Try again.',
      unknownCheck: 'It could not be confirmed that the change was made. Check the result before you try again.',
    },
  },
}
