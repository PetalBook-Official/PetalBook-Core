import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useSpaceGuests } from '@/api/guests'
import type { SpaceInfo } from '@/api/types'
import { Notice } from '@/components/layout/Notice'
import { tgu } from '@/i18n/guests'
import { currentPersonId } from '@/lib/currentPerson'
import { can } from '@/lib/permissions'
import { GuestTextsDialog } from './GuestTexts'

// The notice of a page with texts of guests that could not be written into it, or where guests are paused. It can be put
// away until there is something else to say.
const seenKey = (space: string, page: string) => `pb.guest-texts.${currentPersonId() ?? ''}/${space}/${page}`
function readSeen(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

const words = tgu.texts

export function GuestTextsNotice({ space, page, open }: { space: SpaceInfo; page: string; open: boolean }) {
  const q = useSpaceGuests(space.id, can(space, 'write'))
  const item = q.data?.items.find((x) => x.page === page)
  const key = seenKey(space.id, page)
  const [put, setPut] = useState({ key: '', mark: '' })
  const seen = put.key === key ? put.mark : readSeen(key)
  const mark = item ? `${item.count}|${item.oldest ?? ''}|${item.paused ?? ''}` : ''
  const text = item && mark !== seen ? (item.count > 0 ? words.notice(item.count) : words.noticePaused) : ''
  // It keeps its words while it goes.
  const [last, setLast] = useState(text)
  if (text && text !== last) setLast(text)
  const [looking, setLooking] = useState(false)
  const dismiss = () => {
    try {
      localStorage.setItem(key, mark)
    } catch {
      // Put away until the page is left.
    }
    setPut({ key, mark })
  }
  return (
    <>
      {last && (
        <Notice
          open={open && text !== ''}
          kind="guest-texts"
          tone="warning"
          slot="guest-texts-notice"
          icon={<TriangleAlert />}
          on={last}
          text={last}
          actions={[{ label: words.view, dialog: true, onClick: () => setLooking(true) }]}
          close={{ label: words.dismiss, onClose: dismiss }}
        />
      )}
      {/* Apart from the notice, which goes with the last text while this is still read. */}
      <GuestTextsDialog space={space} page={page} open={looking} onOpenChange={setLooking} />
    </>
  )
}
