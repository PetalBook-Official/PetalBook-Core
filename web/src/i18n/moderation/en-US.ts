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
