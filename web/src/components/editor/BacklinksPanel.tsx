import { Link } from 'react-router'
import { FileText, Loader2 } from 'lucide-react'
import { useBacklinks, useUrls } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { BacklinksFrame, type BacklinksFrameProps } from '@/components/editor/BacklinksFrame'
import { Button } from '@/components/ui/button'
import { Arrive, Rows } from '@/components/ui/motion'
import { t } from '@/i18n'
import { ExcerptText } from '@/components/files/ExcerptText'

// The pages that link to this one, on the right of the page: the page's name, the paragraph the link is in, and
// twenty at a time. It is its own chunk and asks for nothing until it is opened.
export default function BacklinksPanel({ pageId, ...frame }: BacklinksFrameProps & { pageId: string }) {
  const urls = useUrls()
  const q = useBacklinks(pageId)
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const total = q.data?.pages[0]?.total ?? 0
  return (
    <BacklinksFrame {...frame}>
      <Arrive
        waiting={
          q.isPending && (
            <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t.pageLinks.backlinksLoading}
            </div>
          )
        }
      >
        {q.isError && items.length === 0 ? (
          <ErrorState
            error={q.error}
            message={t.fmt.labeled(t.pageLinks.backlinksError, q.error.message)}
            onRetry={() => void q.refetch()}
          />
        ) : items.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{t.pageLinks.backlinksEmpty}</p>
        ) : (
          <>
            <p className="pb-2 text-xs text-muted-foreground" data-testid="backlinks-total">
              {t.pageLinks.backlinksTotal(total)}
            </p>
            <Rows className="flex flex-col gap-3">
              {items.map((b) => (
                <li key={b.id}>
                  <Link to={urls.page(b.id)} className="flex items-center gap-1.5 text-sm font-medium hover:underline">
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{b.untitled ? b.title || t.editor.untitled : b.title}</span>
                  </Link>
                  <p className="mt-0.5 line-clamp-4 text-xs text-muted-foreground">
                    {b.excerpt ? <ExcerptText text={b.excerpt} /> : t.pageLinks.backlinksNoExcerpt}
                  </p>
                </li>
              ))}
            </Rows>
            {q.isError && (
              <ErrorState
                error={q.error}
                message={t.fmt.labeled(t.pageLinks.backlinksError, q.error.message)}
                onRetry={() => void q.fetchNextPage()}
              />
            )}
            {q.hasNextPage && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-3 w-full"
                disabled={q.isFetchingNextPage}
                onClick={() => void q.fetchNextPage()}
              >
                {q.isFetchingNextPage ? t.pageLinks.backlinksLoading : t.pageLinks.backlinksMore}
              </Button>
            )}
          </>
        )}
      </Arrive>
    </BacklinksFrame>
  )
}
