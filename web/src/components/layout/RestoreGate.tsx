import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, spaceApi } from '@/api/client'
import { keys } from '@/api/hooks'
import type { CacheState, SpaceInfo } from '@/api/types'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { TopBar } from '@/components/layout/TopBar'
import { useHomeCapsule } from '@/components/layout/SpaceCapsule'
import { clearRestoring, secondsLeft, useRestoreWait, type RestoreWait } from '@/lib/restoring'
import { ts } from '@/i18n/storage'

const away = (cache: CacheState | undefined) => cache === 'archived' || cache === 'restoring'

// A space that is archived, or being restored, shows the restoring screen in place of its pages and asks again until it
// answers: the server starts the restore with the first request and says how long it needs (docs/api.md, "Archive").
// A space answers restoring to any request while it is away, so the gate also takes over when a request inside an open
// space says so (lib/restoring). It is one handling, for an evicted space as for an archived one.
export function RestoreGate({ space, children }: { space: SpaceInfo; children: ReactNode }) {
  const wait = useRestoreWait(space.id)
  const [fromRow, setFromRow] = useState(() => away(space.storage?.cache))
  const qc = useQueryClient()
  const ready = useCallback(() => {
    setFromRow(false)
    clearRestoring(space.id)
    void qc.invalidateQueries({ queryKey: keys.spaces })
  }, [qc, space.id])
  if (!wait && !fromRow) return <>{children}</>
  return <RestoringScreen space={space} wait={wait} onReady={ready} />
}

function RestoringScreen({
  space,
  wait,
  onReady,
}: {
  space: SpaceInfo
  wait: RestoreWait | undefined
  onReady: () => void
}) {
  const c = ts.restoring
  const capsule = useHomeCapsule()
  const [failed, setFailed] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  // Ask again until the space answers: the answer of a space that is still away sets the wait again.
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const probe = async () => {
      try {
        await spaceApi(space.id).listPages({ limit: 1 })
        if (live) onReady()
      } catch (e) {
        if (!live) return
        if (e instanceof ApiError && e.code === 'restoring') {
          setFailed('')
          timer = setTimeout(() => void probe(), (e.retryAfter ?? 5) * 1000)
        } else setFailed(e instanceof Error && e.message ? e.message : c.failed)
      }
    }
    void probe()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [space.id, attempt, onReady, c.failed])
  const phases = ts.errors.phases as Record<string, string>
  return (
    <>
      <TopBar drawer={!capsule}>{capsule ?? <h1 className="truncate text-sm font-medium">{space.name}</h1>}</TopBar>
      <div role="status" className="mx-auto flex max-w-md flex-col items-center gap-3 px-5 py-24 text-center pb-fade">
        <Spinner className="size-8 text-muted-foreground" />
        <h2 className="text-base font-medium">{c.title}</h2>
        {failed ? (
          <>
            <p className="text-sm text-destructive">{failed}</p>
            <Button
              variant="outline"
              onClick={() => {
                setFailed('')
                setAttempt((n) => n + 1)
              }}
            >
              {c.retry}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm font-medium">{wait ? c.eta(secondsLeft(wait, now)) : c.unknown}</p>
            {wait && phases[wait.phase] && (
              <p className="text-xs text-muted-foreground first-letter:uppercase">{phases[wait.phase]}</p>
            )}
          </>
        )}
        <p className="text-sm text-muted-foreground">{c.help}</p>
      </div>
    </>
  )
}
