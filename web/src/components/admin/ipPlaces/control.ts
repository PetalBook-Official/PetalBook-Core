import type { IpPlacesState, IpSecretName } from '@/api/types'
import { givenAgain, type Values } from './model'

export const partId = (field: string) => `ipPlaces:${field}`

// What the parts of the page are drawn from.
export interface Control {
  v: Values
  state: IpPlacesState
  set: (patch: Partial<Values>) => void
  disabled: boolean
  changed: (field: string) => boolean
}

export const again = (c: Control, name: IpSecretName) => givenAgain(c.v, c.state, name)
