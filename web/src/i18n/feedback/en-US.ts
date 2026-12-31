// The "Send feedback" dialog (docs/api.md, "Feedback"): where it goes, the kind, the text, the page, the two check boxes
// (diagnostics, shown in full before they are sent, and a screenshot) and what the server can answer.

import type { FeedbackMessages } from '../feedbackTypes.ts'

export const feedbackEn: FeedbackMessages = {
  menu: 'Send feedback…',
  title: 'Send feedback',
  description:
    'Tell us about a problem, an idea or a question. It stays on this server and is read by people who run it.',
  to: {
    label: 'Where it goes',
    organization: (name: string) => (name ? `Your organization (${name})` : 'Your organization'),
    site: 'The server’s administrators',
  },
  kind: {
    label: 'What kind',
    problem: 'A problem',
    idea: 'An idea',
    question: 'A question',
  },
  text: {
    label: 'Your message',
    placeholder: 'What happened, or what would you like?',
    counter: (n: number, max: number) => `${n} / ${max}`,
    tooLong: (max: number) => `At most ${max} characters.`,
  },
  page: {
    label: 'The page you are on (sent with it)',
  },
  diagnostics: {
    label: 'Include diagnostics',
    help: 'Helps us reproduce a problem. This is exactly what will be sent:',
    userAgent: 'Client',
    build: 'Interface build',
    screen: 'Screen size',
    language: 'Language',
    unknown: 'unknown',
  },
  screenshot: {
    label: 'Attach a screenshot',
    choose: 'Choose an image',
    help: 'A PNG or JPEG of at most 2 MB. It is kept only with this feedback.',
    remove: 'Remove the screenshot',
    preview: 'The screenshot you attached',
    wrongType: 'Only PNG or JPEG images can be attached.',
    tooBig: 'The image is larger than 2 MB.',
  },
  publicLink: 'Public ideas and votes',
  send: 'Send',
  sending: 'Sending…',
  cancel: 'Cancel',
  sent: 'Thank you, your feedback was sent.',
  errors: {
    limit: 'You have sent the daily limit of feedback. Please try again tomorrow.',
    uploads: 'Too many screenshots are waiting. Please try again in an hour.',
    off: 'Feedback is turned off here.',
    invalid: 'The server did not accept this feedback. Please check it and try again.',
    imageType: 'Only PNG or JPEG images can be attached.',
    network: 'Could not reach the server. Please try again.',
    failed: 'Could not send the feedback.',
  },
}
