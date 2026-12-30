import type { NavMessages } from '../navTypes.ts'

export const navEn: NavMessages = {
  label: 'Main navigation',
  readOnly: 'You can only read in this space.',
  noSpace: 'Create a space first.',
  needAccount: 'Activity needs an account.',
  notInView: 'Activity is not shown in this view.',
  create: {
    label: 'Create',
    page: 'Page',
    pageIn: (where: string) => `Created in “${where}”`,
    noteIn: (inbox: string) => `Saved to “${inbox}”`,
  },
  places: 'Places',
  appearance: 'Appearance',
  moreLinks: 'More links',
  allLinks: (n: number) => `Show all ${n} links`,
}
