import { useMemo } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ArrowLeft } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { useDeleteMyExport, useMyExports } from '@/api/myExports'
import type { MyExport } from '@/api/types'
import { ErrorState } from '@/components/common'
import { MyExportRow } from '@/components/export/MyExportRow'
import { LIST_COLUMN } from '@/components/layout/frames'
import { TopBar } from '@/components/layout/TopBar'
import { topBarButton } from '@/components/layout/topBarStyles'
import { ListSkeleton } from '@/components/skeletons'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { formatBytes } from '@/lib/bytes'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { tmx } from '@/i18n/myExports'

// My exports (docs/api.md, "Large exports as jobs"): the exports the person asked to be made in the background, with
// their state, size and expiry, to download or delete. Only the accounts server has them.
export default function ExportsPage() {
  useDocumentTitle(tmx.title)
  const session = useSession()
  const accounts = session.data?.mode === 'accounts' && !!session.data.user
  const list = useMyExports(accounts)
  const del = useDeleteMyExport()
  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const limits = list.data?.limits

  const remove = (e: MyExport) => {
    const active = e.state === 'queued' || e.state === 'running'
    del.mutate(e.id, {
      onSuccess: () => toast.success(active ? tmx.canceled : tmx.deleted, { duration: 1500 }),
      onError: (err) => toast.error(err instanceof Error && err.message ? err.message : tmx.deleteFailed),
    })
  }

  if (session.data && !accounts) return <NotFoundPage />

  return (
    <div className="flex min-h-svh flex-col" data-slot="exports-page">
      <TopBar>
        <Link to="/" aria-label={tmx.back} className={`${topBarButton} md:hidden`}>
          <ArrowLeft className="size-5" />
        </Link>
        <h1 className="truncate text-base font-semibold">{tmx.title}</h1>
      </TopBar>
      <main className={LIST_COLUMN}>
        <p className="mb-4 text-sm text-muted-foreground">{tmx.description}</p>
        {limits && (
          <p
            className="mb-4 rounded-xl border bg-card px-3 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere]"
            data-slot="exports-limits"
            aria-label={tmx.limitsLabel}
          >
            {tmx.limits(
              items.filter((e) => e.state === 'ready').length,
              limits.kept,
              formatBytes(limits.usedBytes),
              formatBytes(limits.bytes),
            )}
          </p>
        )}
        {list.isPending && accounts && <ListSkeleton toolbar={false} />}
        {list.isError && !list.data && <ErrorState message={tmx.loadFailed} onRetry={() => void list.refetch()} />}
        {items.length > 0 && (
          <ul className="space-y-2" aria-label={tmx.list}>
            {items.map((e) => (
              <MyExportRow key={e.id} item={e} busy={del.isPending} onRemove={remove} />
            ))}
          </ul>
        )}
        {list.isSuccess && items.length === 0 && (
          <div
            className="rounded-xl border px-4 py-10 text-center text-sm text-muted-foreground"
            data-slot="exports-empty"
          >
            <p className="font-medium text-foreground">{tmx.empty}</p>
            <p className="mt-1">{tmx.emptyHelp}</p>
          </div>
        )}
      </main>
    </div>
  )
}
