import { useState } from 'react'
import { Ban } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { keys } from '@/api/hooks'
import type { Grant } from '@/api/types'
import { SectionSkeleton } from '@/components/skeletons'
import { GrantItem } from '@/components/tokens/GrantItem'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { oa } from '@/i18n/oauth'
import { SettingsSection } from './SettingsParts'
import { Reveal, Rows } from '@/components/ui/motion'

// The apps connected to the account through the approval page, and a way to
// disconnect one. The server answers 404 when it has no authorization server
// (no public address, or MCP switched off): then the section is not there.
export default function GrantsSection({ off = false }: { off?: boolean }) {
  const qc = useQueryClient()
  const list = useQuery({
    queryKey: keys.grants,
    queryFn: ({ signal }) => api.grants(signal),
    staleTime: 15_000,
    retry: false,
  })
  const [revoking, setRevoking] = useState<Grant | null>(null)
  const [busy, setBusy] = useState(false)

  const revoke = async () => {
    if (!revoking) return
    setBusy(true)
    try {
      await api.revokeGrant(revoking.id)
      toast.success(oa.yours.revoked)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : oa.yours.revokeFailed)
    }
    void qc.invalidateQueries({ queryKey: keys.grants })
    setRevoking(null)
    setBusy(false)
  }

  // No authorization server here: nothing to show, and nothing to explain. With MCP off nothing new is connected: with
  // none to disconnect either, there is nothing to say. The room that was held closes then.
  const none = list.isError
    ? list.error instanceof ApiError && list.error.status === 404
    : off && list.isSuccess && list.data.grants.length === 0
  const body = list.isPending ? (
    <SectionSkeleton rows={1} />
  ) : none ? null : (
    <SettingsSection title={oa.yours.title} description={off ? oa.yours.off : oa.yours.help}>
      {list.isError ? (
        <p className="text-sm text-destructive" role="alert">
          {`${oa.yours.loadFailed}: ${list.error.message}`}
        </p>
      ) : (
        <>
          {list.data.grants.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{oa.yours.none}</p>}
          <Rows className="w-full min-w-0 divide-y divide-border/60 rounded-lg border empty:hidden">
            {list.data.grants.map((g) => (
              <GrantItem
                key={g.id}
                grant={g}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={oa.yours.revokeLabel(g.client.name)}
                    onClick={() => setRevoking(g)}
                  >
                    <Ban aria-hidden="true" />
                    {oa.yours.revoke}
                  </Button>
                }
              />
            ))}
          </Rows>
        </>
      )}
      <AlertDialog open={revoking !== null} onOpenChange={(open) => !open && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{oa.yours.revokeTitle}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {revoking ? oa.yours.revokeHelp(revoking.client.name) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{oa.yours.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={busy && oa.yours.revokeConfirm}
              onClick={() => void revoke()}
            >
              {oa.yours.revokeConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
  return <Reveal open={!none}>{body}</Reveal>
}
