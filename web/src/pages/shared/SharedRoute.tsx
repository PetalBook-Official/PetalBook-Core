// `/shared/{space}/{id}`: another shared page that a link of one leads to, shown alone like it. No key is in it: the
// account, or the pass of this device, says whether it may be read.

import { useParams } from 'react-router'
import { FileX } from 'lucide-react'
import { ShareNotice } from '@/components/shared/Notice'
import { ReaderFrame } from '@/components/shared/ReaderFrame'
import { SharedView } from '@/components/shared/SharedView'
import { tps } from '@/i18n/pageSharing'

const sharedHref = (space: string, page: string) => `/shared/${encodeURIComponent(space)}/${encodeURIComponent(page)}`

export default function SharedRoute() {
  const { space = '', id = '' } = useParams()
  const back = sharedHref(space, id)
  return (
    <SharedView
      key={`${space}/${id}`}
      space={space}
      page={id}
      pageHref={sharedHref}
      frame={(title, body) => (
        <ReaderFrame title={title} back={back}>
          {body}
        </ReaderFrame>
      )}
      missing={
        <ReaderFrame title={null} back={back}>
          <ShareNotice icon={FileX} title={tps.reader.noTitle} text={tps.reader.goneText} />
        </ReaderFrame>
      }
    />
  )
}
