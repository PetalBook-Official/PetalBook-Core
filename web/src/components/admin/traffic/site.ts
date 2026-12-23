// What the list, the drawer and the CSV say of a site the same way.

import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import type { TrafficSiteInfo } from '@/api/types'
import { tp } from '@/i18n/publish'
import { actionError } from '../spaceActionError'

// What a site is called where its space has no name.
export const titleOf = (s: TrafficSiteInfo) => s.name || s.slug || s.space

// Who took it down, in words; null while it is not down.
export const takenDownText = (s: TrafficSiteInfo): string | null =>
  !s.down
    ? null
    : s.downBy === 'site'
      ? tp.admin.badgeBySite
      : s.downBy === 'organisation'
        ? tp.traffic.drawer.byOrganization
        : tp.admin.badge

export const openSite = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer')

export async function copyAddress(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.success(tp.traffic.copied)
  } catch {
    toast.error(tp.traffic.copyFailed)
  }
}

// The site may take a site down after it was read: the refusal of the lift says it in the same words.
export const liftError = (e: unknown) =>
  e instanceof ApiError && e.code === 'site_decision' ? tp.admin.liftBySite : actionError(e)
