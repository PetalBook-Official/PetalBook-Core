// The lines an organization's administrator is not shown where held settings are left out: those with nothing to choose,
// and those that only say more about one of them.

import type { TenantSetting } from '@/api/types'
import { nothingToChoose } from '../SettingsPanel'
import { thirdPartyNothing } from './thirdPartyRows'

// The limits of editing by guests say nothing while the organization cannot have it.
const guestNothing = (s: TenantSetting, all: readonly TenantSetting[]) =>
  s.key.startsWith('sharing.guest.') &&
  all.some((x) => x.key === 'sharing.guestEdit' && x.effective !== true && nothingToChoose(x))

export const leftOut = (s: TenantSetting, all: readonly TenantSetting[]) =>
  nothingToChoose(s) || thirdPartyNothing(s, all) || guestNothing(s, all)
