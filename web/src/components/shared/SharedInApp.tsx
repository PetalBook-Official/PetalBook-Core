// The address of a page in a space the person does not have (`/s/{space}/p/{id}`): where the page is shared with them,
// by its organization or by a link they opened, it stands there alone, beside their own sidebar.

import type { ReactNode } from 'react'
import { Link2 } from 'lucide-react'
import { BarTitle } from '@/components/layout/BarTitle'
import { TopBar } from '@/components/layout/TopBar'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { spaceUrls } from '@/lib/urls'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { SharedView } from './SharedView'

const pageHref = (space: string, page: string) => spaceUrls(space).page(page)

export default function SharedInApp({
  space,
  id,
  missing = <NotFoundPage message={t.editor.spaceMissing} />,
}: {
  space: string
  id: string
  // Where the page is not shared with them.
  missing?: ReactNode
}) {
  return (
    <SharedView
      key={`${space}/${id}`}
      space={space}
      page={id}
      pageHref={pageHref}
      missing={missing}
      frame={(title, body) => (
        <>
          <TopBar>
            <BarTitle icon={Link2}>{title ?? tps.shared.title}</BarTitle>
          </TopBar>
          <Titled title={title} />
          {body}
        </>
      )}
    />
  )
}

function Titled({ title }: { title: string | null }) {
  useDocumentTitle(title ? `${title} · ${t.appName}` : t.appName)
  return null
}
