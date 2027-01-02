import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { ApiError, spaceApi } from '@/api/client'
import { useSpaceGuests } from '@/api/guests'
import { useActiveSpace } from '@/api/hooks'
import type { GuestTextsOfPage, SpaceInfo } from '@/api/types'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { ListEnd, useLongList } from '@/components/ui/long-list'
import { Reveal, Rows } from '@/components/ui/motion'
import { SkeletonInline } from '@/components/ui/skeleton-inline'
import { t } from '@/i18n'
import { tgu } from '@/i18n/guests'
import { ROW, ROW_LIST, ROW_LIST_OUT, ROW_SECOND, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import { can } from '@/lib/permissions'
import { shortDate } from '@/lib/time'
import { cn } from '@/lib/utils'
import { GuestTextsDialog } from './GuestTexts'

const words = tgu.texts
// So many pages are listed, and their titles asked for, at a time.
const STEP = 20
const NONE: GuestTextsOfPage[] = []

// The pages of a space with texts of guests, in its settings: the only way to those of a page that was deleted.
export function GuestTextsSection() {
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  const writes = can(space, 'write')
  const q = useSpaceGuests(space?.id ?? '', writes)
  const items = (writes && q.data?.items) || NONE
  const [looked, setLooked] = useState<{ page: string; open: boolean } | null>(null)
  if (!space) return null
  return (
    <>
      <Reveal open={items.length > 0}>
        {items.length > 0 && (
          <div className="pt-6">
            <SettingsSection title={words.title} description={words.listAbout}>
              <Pages space={space} items={items} onLook={(page) => setLooked({ page, open: true })} />
            </SettingsSection>
          </div>
        )}
      </Reveal>
      {looked && (
        <GuestTextsDialog
          key={looked.page}
          space={space}
          page={looked.page}
          open={looked.open}
          onOpenChange={(open) => setLooked({ page: looked.page, open })}
        />
      )}
    </>
  )
}

function Pages({
  space,
  items,
  onLook,
}: {
  space: SpaceInfo
  items: GuestTextsOfPage[]
  onLook: (page: string) => void
}) {
  const more = useLongList(items, (x) => x.page, { first: STEP, from: Infinity })
  // The list names pages by id alone; one that is not found was deleted.
  const titles = useQueries({
    queries: more.shown.map((x) => ({
      queryKey: ['space', space.id, 'guest-title', x.page],
      queryFn: ({ signal }: { signal: AbortSignal }) => spaceApi(space.id).getPage(x.page, signal, true),
      retry: false,
      staleTime: 60_000,
    })),
  })
  return (
    <>
      <Rows as="ul" className={cn(ROW_LIST, ROW_LIST_OUT)}>
        {more.shown.map((x, i) => {
          const q = titles[i]
          const gone = q.error instanceof ApiError && q.error.status === 404
          const second = [
            x.count > 0 && words.count(x.count),
            x.oldest && words.oldest(shortDate(new Date(x.oldest))),
            x.paused && words.pausedShort,
          ]
          return (
            <li key={x.page} className="min-w-0">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => onLook(x.page)}
                className={cn(
                  ROW,
                  ROW_TWO,
                  'w-full text-left outline-none keys:focus-visible:ring-2 keys:focus-visible:ring-ring/50',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn('block', ROW_TITLE)}>
                    {q.isPending ? (
                      <SkeletonInline className="w-32" />
                    ) : gone ? (
                      words.deletedPage
                    ) : (
                      String(q.data?.meta.title || t.editor.untitled)
                    )}
                  </span>
                  <span className={cn('block', ROW_SECOND)}>{second.filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          )
        })}
      </Rows>
      <ListEnd none={false} next={more.next} onMore={more.showMore} />
    </>
  )
}
