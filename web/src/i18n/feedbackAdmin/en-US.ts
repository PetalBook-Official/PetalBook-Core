// The administration's Feedback list (docs/api.md, "Feedback"): what people sent to the organization or to the site, the
// open and the closed, one item's detail, and closing it with an optional reply.

import type { FeedbackAdminMessages } from '../feedbackAdminTypes.ts'

export const feedbackAdminEn: FeedbackAdminMessages = {
  tab: 'Feedback',
  title: 'Feedback',
  helpOrg: 'What people in this organization sent to its administrators. It is kept for 365 days.',
  helpSite: 'What people sent to the administrators of this server. It is kept for 365 days.',
  loadFailed: 'Could not load the feedback',
  filter: {
    label: 'Show',
    open: 'Open',
    closed: 'Closed',
  },
  empty: { open: 'Nothing open.', closed: 'Nothing closed yet.' },
  more: 'Load more',
  kinds: { problem: 'Problem', idea: 'Idea', question: 'Question' },
  row: {
    from: (name: string) => `From ${name}`,
    screenshot: 'Has a screenshot',
    replied: 'Replied',
    open: (kind: string, name: string) => `Open ${kind} from ${name}`,
  },
  detail: {
    loadFailed: 'Could not load this feedback',
    state: { open: 'Open', closed: 'Closed' },
    sender: 'Sender',
    sent: 'Sent',
    page: 'Page',
    text: 'Message',
    diagnostics: 'Diagnostics',
    diag: {
      version: 'App version',
      userAgent: 'Client',
      build: 'Interface build',
      screen: 'Screen size',
      language: 'Language',
    },
    noDiagnostics: 'No diagnostics were sent.',
    screenshot: 'Screenshot',
    screenshotAlt: 'The screenshot the sender attached',
    reply: 'Reply',
    noReply: 'Closed without a reply.',
    closedBy: (name: string, when: string) => `Closed by ${name}, ${when}`,
  },
  close: {
    button: 'Close',
    title: 'Close this feedback',
    help: 'A reply is optional. If you write one, the sender gets it as a notification.',
    replyLabel: 'Reply to the sender (optional)',
    counter: (n: number, max: number) => `${n} / ${max}`,
    tooLong: (max: number) => `At most ${max} characters.`,
    submit: 'Close it',
    cancel: 'Cancel',
    done: 'Feedback closed.',
    already: 'This feedback was closed already.',
    failed: 'Could not close the feedback.',
  },
}
