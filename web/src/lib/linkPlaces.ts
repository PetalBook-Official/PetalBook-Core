// Where a link of the site can be shown, and how it looks there (docs/api.md, "Links"). A place that is not here is one a
// newer server or client knows: it is left out.

import type { SiteLinkLook, SiteLinkPlace, SiteLinkPlaces } from '../api/types.ts'

// The looks each place has; the first is the one a link begins with there. A menu and a list always have the name; the
// foot of the sidebar has room for icons alone; the rows at the foot of a page have either.
const LOOKS: Record<SiteLinkPlace, readonly SiteLinkLook[]> = {
  menu: ['label'],
  sidebar: ['icon'],
  about: ['label'],
  signIn: ['label', 'icon'],
  shared: ['label', 'icon'],
}

export const LINK_PLACES = Object.keys(LOOKS) as readonly SiteLinkPlace[]

/** Whether there is a look to choose there. */
export const hasLooks = (place: SiteLinkPlace): boolean => LOOKS[place].length > 1

export const firstLook = (place: SiteLinkPlace): SiteLinkLook => LOOKS[place][0]!

export const isLook = (place: SiteLinkPlace, look: unknown): look is SiteLinkLook =>
  LOOKS[place].includes(look as SiteLinkLook)

/** The places of `places` that are among `only`, in their one order. */
export function placesAmong(places: SiteLinkPlaces, only: readonly SiteLinkPlace[] = LINK_PLACES): SiteLinkPlaces {
  const out: SiteLinkPlaces = {}
  for (const p of LINK_PLACES) if (only.includes(p) && places[p]) out[p] = places[p]
  return out
}
