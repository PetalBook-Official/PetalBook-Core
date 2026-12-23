import type { LicensesMessages } from '../licensesTypes.ts'

export const licensesEn: LicensesMessages = {
  title: 'Open source licenses',
  description: 'Copyright notices and license texts of the third-party software and fonts in this application.',
  loading: 'Loading…',
  failed: 'The list of licenses could not be loaded.',
  retry: 'Try again',
  unlisted: 'License not listed',
  missing: 'The license text of this component is not yet included.',
  within: (name) => `Distributed as part of ${name}.`,
}
