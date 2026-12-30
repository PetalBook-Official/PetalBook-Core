// The links of the site for its administrators (docs/api.md, "Links"): one list, read and written whole.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { featuresKey } from '@/lib/features'
import { keepHelp } from '@/lib/lastHelp'
import { readyIcons } from '@/lib/linkIcons'
import { appClients } from '@/lib/tenantClient'
import { api, ApiError, request } from './client'
import { keys } from './hooks'
import type { AdminSiteLink, SiteLinks, SiteLinksInput } from './types'

export const siteLinksKey = ['admin', 'links'] as const
const read = (signal?: AbortSignal) => request<SiteLinks>('/admin/links', { signal })

export function useSiteLinkList() {
  return useQuery({ queryKey: siteLinksKey, queryFn: ({ signal }) => read(signal), staleTime: 5_000 })
}

/** What a change makes of the list as it is now; null where what it changes is not there any more. */
export type LinksChange = (links: AdminSiteLink[]) => AdminSiteLink[] | null

/** Another administrator removed the link that was to be changed. */
export class LinkGone extends Error {}
export const isLinksConflict = (e: unknown): boolean => e instanceof ApiError && e.code === 'conflict'

// A change is made to the list that was read last. Where somebody else wrote it meanwhile the server refuses it, and the
// list is read again before the refusal is told: the same change, asked for once more, is then made to the new one.
export function useChangeLinks() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (change: LinksChange) => {
      const now = qc.getQueryData<SiteLinks>(siteLinksKey)
      const links = now && change(now.links)
      if (!now || !links) throw new LinkGone()
      const body: SiteLinksInput = { rev: now.rev, links }
      try {
        return await request<SiteLinks>('/admin/links', { method: 'PUT', body })
      } catch (e) {
        if (isLinksConflict(e)) await qc.invalidateQueries({ queryKey: siteLinksKey })
        throw e
      }
    },
    onSuccess: (links) => {
      qc.setQueryData(siteLinksKey, links)
      // The administrator's own menus have them too: read at once, also where nothing shows them at this moment, so the
      // old list is not drawn first when something does.
      for (const c of new Set([qc, ...appClients()]))
        void c.invalidateQueries({ queryKey: featuresKey, refetchType: 'all' })
      void qc.invalidateQueries({ queryKey: keys.providers })
      // And the page a sign-out leads to.
      void api.providers().then(async (now) => {
        await readyIcons(now.links)
        keepHelp(undefined, { contact: now.contact ?? '', links: now.links ?? [] })
      })
    },
  })
}
