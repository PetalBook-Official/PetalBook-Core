import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  announcementKeys,
  announcementsApi,
  type AnnouncementConditions,
  type AnnouncementDevices,
  type AnnouncementInput,
} from '@/api/announcements'
import { content } from '@/i18n'
import { tan } from '@/i18n/announcements'
import { useAdminPaths } from '../TenantScope'

export type Template = 'blank' | 'maintenance' | 'update' | 'security'

const KIND = { maintenance: 'warning', update: 'warning', security: 'urgent' } as const

// The phones on a version older than the newest in use.
function olderPhones(d: AnnouncementDevices): AnnouncementConditions {
  const platforms = d.platforms.flatMap(({ platform, versions }) =>
    (platform === 'ios' || platform === 'android') && versions[0]?.older
      ? [{ platform, from: '', below: versions[0].version }]
      : [],
  )
  return { platforms, role: '', langs: [] }
}

// Makes a draft, empty, from a template or as a copy of another announcement, and opens its page.
export function useCreateAnnouncement() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { path } = useAdminPaths()
  const [busy, setBusy] = useState(false)
  const make = async (input: () => Promise<Partial<AnnouncementInput> & { from?: string }>) => {
    if (busy) return
    setBusy(true)
    try {
      const made = await announcementsApi.create(await input())
      qc.setQueryData(announcementKeys.one(made.id), made)
      void qc.invalidateQueries({ queryKey: announcementKeys.lists, refetchType: 'none' })
      void navigate(path('announcements', made.id))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tan.create.failed)
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    copy: (from: string) => make(async () => ({ from })),
    start: (t: Template) =>
      make(async () => {
        if (t === 'blank') return { kind: 'general' }
        const conditions =
          t === 'update'
            ? olderPhones(
                await qc.fetchQuery({
                  queryKey: announcementKeys.devices,
                  queryFn: ({ signal }) => announcementsApi.devices(signal),
                  staleTime: 60_000,
                }),
              )
            : undefined
        return { kind: KIND[t], lang: content, texts: { [content]: { ...tan.templates[t] } }, conditions }
      }),
  }
}
