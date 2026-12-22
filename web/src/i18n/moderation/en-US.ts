// The English words of reports and content rules (typed in ../moderationTypes.ts).

import type { ModerationMessages } from '../moderationTypes.ts'

export const moderationEn: ModerationMessages = {
  // What a report is about.
  kinds: {
    public_page: 'Public page',
    publisher: 'Publisher',
    page: 'Page',
    space: 'Space',
    person: 'Person',
  },
  // The categories of a report.
  categories: {
    spam: 'Spam, fraud, or malware',
    harassment: 'Harassment, bullying, or threats',
    hate: 'Hatred against a group of people',
    sexual: 'Sexual content',
    child_safety: 'Sexual content involving minors',
    violence: 'Violence or self-harm',
    privacy: 'Private information or impersonation',
    copyright: 'Used without permission',
    other: 'Something else, or against the law',
  },
  // The content rules (/rules), the same on every server.
  rules: {
    // As a link inside a sentence.
    name: 'content rules',
    title: 'Content rules',
    intro: 'Do not publish or share:',
    items: [
      'sexual content involving minors',
      'pornography',
      'threats, harassment, or bullying',
      'hatred against people for who they are',
      'praise of or instructions for violence or self-harm',
      'other people’s private information',
      'spam, fraud, or malware',
      'content you have no right to use',
      'anything else that is against the law',
    ],
    outro:
      'Content that breaks these rules can be taken down, and accounts that break them can be disabled. Report a problem with “Report” on the page or the person.',
    back: 'Back to the app',
    signIn: 'Back to sign in',
  },
  contact: {
    label: 'Contact',
    line: 'Contact:',
  },
  // The dialog a report is sent with.
  report: {
    page: 'Report page…',
    space: 'Report space…',
    person: 'Report…',
    publicPage: 'Report this page…',
    publisher: 'Report the publisher…',
    title: {
      public_page: 'Report this public page',
      publisher: 'Report the publisher',
      page: 'Report this page',
      space: 'Report this space',
      person: 'Report this person',
    },
    category: 'Reason',
    choose: 'Choose a reason',
    text: 'Details',
    textOptional: 'Details (optional)',
    textHelp: 'For an attachment, cover, or older version, say where to look.',
    counter: (n: number, max: number) => `${n} of ${max}`,
    toSite: 'Send to the site administrators instead of the organization',
    childSafety: 'This report goes to the site administrators.',
    seen: 'Those who handle the report see your name. The person you report does not.',
    copy: 'A copy of what you report is sent with it.',
    send: 'Send report',
    cancel: 'Cancel',
    sentTitle: 'Report sent',
    reviewedTitle: 'Already reviewed',
    sentOrganization: (hours: number) =>
      `It was sent to the administrators of your organization. It is expected to be reviewed within ${hours} hours.`,
    sentSite: (hours: number) =>
      `It was sent to the site administrators. It is expected to be reviewed within ${hours} hours.`,
    reviewed:
      'You reported this before, and it was reviewed without action. Your report was counted and nothing new was opened.',
    done: 'Done',
    errors: {
      limit: 'You have reached the limit of reports for one day. Try again later.',
      gone: 'This is no longer available to report.',
      failed: 'Could not send the report. Try again.',
      category: 'Choose a reason.',
      text: 'Describe the problem.',
      tooLong: (max: number) => `Use at most ${max} characters.`,
    },
  },
  // /report: where the footer of a public page leads.
  reportPage: {
    title: 'Report a public page',
    page: (url: string) => `Page: ${url}`,
    signedIn: 'Choose what to report. A copy of the public page is sent with the report.',
    signedOut: 'To send a report, sign in, or write to the contact address.',
    signedOutNoContact: 'To send a report, sign in.',
    signIn: 'Sign in',
    noPage: 'Open the public page and choose “Report” at the bottom of it.',
    back: 'Back to the app',
  },
  // The sentences of the notification center.
  notice: {
    received: {
      title: (site, n) =>
        n === 1
          ? site
            ? 'New report for the site administrators'
            : 'New report for your organization'
          : site
            ? `${n} new reports for the site administrators`
            : `${n} new reports for your organization`,
    },
    closed: {
      title: (title) => `Your report of “${title}” was reviewed`,
      acted: 'Action was taken.',
      none: 'No breach of the content rules was found.',
    },
    // To the person concerned, or to the owners of the space.
    acted: {
      title: (title) => `An administrator took action on “${title}”`,
      actions: {
        warn: 'Warning',
        unpublish_space: 'The public pages of the space were taken down',
        disable_space: 'The space was disabled',
        suspend_member: 'Your membership of the organization was suspended',
        clear_profile: 'Your picture, name, and username were removed',
        disable_account: 'Your account was disabled',
      },
      join: '; ',
      body: (actions, category) => `${actions}. Reason: ${category}.`,
      username: (name) => `Your new username is ${name}. Sign in with it or with your email address.`,
      contact: (contact) => `To object, write to ${contact}.`,
      feedback: 'To object, use Feedback.',
    },
    overturned: { title: (title) => `The decision on “${title}” was withdrawn` },
  },
}
