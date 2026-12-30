// Where a link of the site can be shown, and how it looks there (docs/api.md, "Links"). A place that is not here is one a
// newer server or client knows: it is left out.

import type { SiteLinkLook, SiteLinkPlace, SiteLinkPlaces } from '../api/types.ts'

export const LINK_PLACES: readonly SiteLinkPlace[] = ['menu', 'help', 'about', 'signIn', 'shared']

// The rows of buttons at the foot of a page have room for an icon alone; a menu and a list always have the name.
export const hasLooks = (place: SiteLinkPlace): boolean => place === 'signIn' || place === 'shared'

export const isLook = (place: SiteLinkPlace, look: unknown): look is SiteLinkLook =>
  look === 'label' || (look === 'icon' && hasLooks(place))

/** The places of `places` that are among `only`, in their one order. */
export function placesAmong(places: SiteLinkPlaces, only: readonly SiteLinkPlace[] = LINK_PLACES): SiteLinkPlaces {
  const out: SiteLinkPlaces = {}
  for (const p of LINK_PLACES) if (only.includes(p) && places[p]) out[p] = places[p]
  return out
}
