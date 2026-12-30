// The steps of general access (docs/api.md, "Sharing: a space open to its organization"): who may open something beside
// the people with access, narrowest first, and what may be given at each. This list is the one place a further step is
// added: the menus, the sentences and the questions are drawn from it.

import { Building2, CircleHelp, Eye, Link2, Lock, PencilLine, type LucideIcon } from 'lucide-react'
import type { GeneralAccess, GeneralChoice, GeneralLevel, GeneralWho } from '@/api/types'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'

export interface Question {
  title: string
  text: string
  confirm: string
}

export interface Step {
  who: GeneralWho
  icon: LucideIcon
  name: (org: string) => string
  about: (org: string) => string
  // In the list of what may be given; without one, the words of the level (LEVELS).
  levelAbout?: (access: GeneralLevel) => string
  // What may be given at it, least first; none: there is nothing to choose.
  levels: readonly Exclude<GeneralLevel, ''>[]
  // Who and what in one sentence ("Everyone in Acme can read").
  sentence: (access: GeneralLevel, org: string) => string
  // Asked before a space is opened to it.
  question?: (access: GeneralLevel, space: string, org: string) => Question
}

// With, in an organization, who else may open it: no space after a full stop that has its own.
export const andEveryone = (text: string, org: string | undefined): string =>
  org ? [text, tps.ask.everyone(org)].join(text.endsWith('。') ? '' : ' ') : text

export const STEPS: readonly Step[] = [
  {
    who: 'members',
    icon: Lock,
    name: () => tsh.whoMembers,
    about: () => tsh.whoMembersAbout,
    levels: [],
    sentence: () => tsh.whoMembers,
  },
  {
    who: 'organization',
    icon: Building2,
    name: tsh.whoOrganization,
    about: () => tsh.whoOrganizationAbout,
    levels: ['read', 'edit'],
    sentence: (access, org) => (access === 'edit' ? tsh.edit(org) : tsh.read(org)),
    question: (access, space, org) =>
      access === 'edit'
        ? { title: tsh.editTitle(space, org), text: tsh.editText(org), confirm: tsh.allow }
        : { title: tsh.openTitle(space, org), text: tsh.openText(org), confirm: tsh.open },
  },
  {
    // Who has the link of the space, with an account ('anyone' is a page's alone).
    who: 'signedIn',
    icon: Link2,
    name: () => tps.who.signedIn,
    about: (org) => (org ? tps.about.signedIn(org) : tps.about.signedInNoOrg),
    // Who only reads by the link is not shown the history.
    levelAbout: (access) => (access === 'edit' ? tsh.canEditLinkAbout : tsh.canReadLinkAbout),
    levels: ['read', 'edit'],
    sentence: (access) => (access === 'edit' ? tsh.linkEdit : tsh.linkRead),
    question: (access, space, org) => {
      return access === 'edit'
        ? { title: tps.ask.signedInEdit.title, text: andEveryone(tsh.linkEditText(space), org), confirm: tsh.allow }
        : { title: tsh.linkTitle, text: andEveryone(tsh.linkText(space), org), confirm: tps.ask.signedIn.confirm }
    },
  },
]

export const LEVELS = {
  read: { icon: Eye, name: tsh.canRead, about: tsh.canReadAbout },
  edit: { icon: PencilLine, name: tsh.canEdit, about: tsh.canEditAbout },
} as const

export const MEMBERS_ONLY: GeneralAccess = { who: 'members', access: '' }

const at = (who: GeneralWho) => STEPS.findIndex((s) => s.who === who)
// One of a newer server that this version does not know: it is shown by its name, and nothing is changed about it.
const unknown = (who: GeneralWho): Step => ({
  who,
  icon: CircleHelp,
  name: () => who,
  about: () => '',
  levels: [],
  sentence: (access) => (access ? `${who} · ${access}` : who),
})
export const stepOf = (who: GeneralWho): Step => STEPS[at(who)] ?? unknown(who)
export const isKnown = (g: GeneralAccess) => {
  const levels: readonly GeneralLevel[] | undefined = STEPS[at(g.who)]?.levels
  return !!levels && (levels.length ? levels.includes(g.access) : g.access === '')
}

export const generalLabel = (g: GeneralAccess, org: string) => stepOf(g.who).sentence(g.access, org)

export const sameGeneral = (a: GeneralAccess, b: GeneralAccess) => a.who === b.who && a.access === b.access

const levelRank = (a: GeneralLevel) => ['', 'read', 'edit'].indexOf(a)
// Whether somebody may do more with `to` than with `from`: more people, or more for the same.
export const widens = (from: GeneralAccess, to: GeneralAccess) =>
  at(to.who) > at(from.who) || levelRank(to.access) > levelRank(from.access)

export const allows = (choices: readonly GeneralChoice[], g: GeneralAccess) =>
  choices.some((c) => c.who === g.who && c.access.includes(g.access))

// What a step starts with: what is given now if it may be, else the least that may.
export function startAt(who: GeneralWho, now: GeneralAccess, can: (g: GeneralAccess) => boolean): GeneralAccess {
  const all = stepOf(who).levels.map((access) => ({ who, access }))
  if (all.length === 0) return { who, access: '' }
  return all.find((g) => g.access === now.access && can(g)) ?? all.find(can) ?? all[0]
}
