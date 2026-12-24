import type { GuideMessages } from '../guideTypes.ts'

export const guideEn: GuideMessages = {
  stepOf: (n: number, total: number) => `Step ${n} of ${total}`,
  steps: 'Steps',
  back: 'Back',
  next: 'Next',
  done: 'Done',
  edit: 'Go back to this step',
  advanced: 'Advanced: fill in directly',
  useGuide: 'Use the setup guide',
  copy: 'Copy',
  copyOf: (what: string) => `Copy “${what}”`,
  copied: 'Copied',
  copyFailed: 'Could not copy: select it and copy it yourself.',
  newTab: '(opens in a new page)',
  newTabInApp: '(opens outside the app)',
  test: 'Test the connection',
  testing: 'Testing…',
  testOk: 'The connection works.',
  testFailed: 'The connection did not work.',
  outside: 'You do this one outside PetalBook',
  inside: 'You do this one here',
}
