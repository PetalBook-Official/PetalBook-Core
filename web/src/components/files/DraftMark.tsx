import { Badge } from '@/components/ui/badge'
import type { Found } from '@/components/search/searchModel'
import type { PageSummary } from '@/api/types'
import { t } from '@/i18n'

// The mark of a search result that only the person's own draft matches (docs/api.md, "Drafts: in search"): the state,
// not a button.
export function DraftMark({ page }: { page: PageSummary }) {
  if (!(page as Found).draftOnly) return null
  return (
    <Badge variant="secondary" data-slot="draft-mark">
      {t.search.draft}
    </Badge>
  )
}
