// The people one has blocked (docs/api.md, "Blocking, and invitations to a space"): one button that opens a dialog, and
// the list, which holds a thousand. Unblocking restores nothing, so it asks nothing.

import { useState } from 'react'
import { toast } from 'sonner'
import { useBlocks, useUnblock, type Block } from '@/api/blocks'
import { ErrorState } from '@/components/common'
import { useTenant } from '@/components/layout/TenantProvider'
import { Avatar } from '@/components/people/Avatar'
import { BlockDialog } from '@/components/people/BlockDialog'
import { AddButton } from '@/components/people/FormDialog'
import { LongList, Names, useListView } from '@/components/sharing/People'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Arrive } from '@/components/ui/motion'
import { failureText } from '@/lib/failure'
import { shortDate } from '@/lib/time'
import { tbl } from '@/i18n/blocking'
import { SettingsBlock, SettingsSection } from './SettingsParts'

export default function BlockedPanel() {
  const words = tbl.section
  const blocks = useBlocks()
  const unblock = useUnblock()
  const view = useListView()
  const [adding, setAdding] = useState(false)
  const title = 'blocked-heading'
  const { places } = useTenant()

  const lift = async ({ user }: Block) => {
    try {
      await unblock.mutateAsync(user.id)
      toast.success(tbl.toast.unblocked(user.name))
    } catch (e) {
      toast.error(`${words.unblockFailed}: ${failureText(e)}`)
    }
  }

  const rows = (blocks.data?.blocks ?? []).map((b) => ({
    key: b.user.id,
    words: [b.user.name, b.user.username],
    leaving: unblock.isPending && unblock.variables === b.user.id,
    node: (
      <>
        <Avatar id={b.user.id} name={b.user.name} username={b.user.username} />
        <Names name={b.user.name} under={`@${b.user.username}`} note={words.since(shortDate(new Date(b.created)))} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0 touch-hit-y"
          aria-label={words.unblockNamed(b.user.name)}
          busy={unblock.isPending && unblock.variables === b.user.id && words.unblock}
          disabled={unblock.isPending}
          onClick={() => void lift(b)}
        >
          {words.unblock}
        </Button>
      </>
    ),
  }))

  return (
    <SettingsSection
      title={words.title}
      id={title}
      help={places.length > 1 ? `${words.about} ${words.aboutOrganizations}` : words.about}
      actions={<AddButton onClick={() => setAdding(true)}>{words.add}</AddButton>}
    >
      {adding && <BlockDialog onClose={() => setAdding(false)} />}
      <SettingsBlock className="px-3 py-2">
        <Arrive waiting={blocks.isPending && <SectionSkeleton />}>
          {blocks.isError && !blocks.data ? (
            <ErrorState error={blocks.error} message={words.loadFailed} onRetry={() => void blocks.refetch()} />
          ) : rows.length === 0 ? (
            <p className="pb-fade text-sm text-muted-foreground">{words.empty}</p>
          ) : (
            <LongList
              rows={rows}
              view={view}
              search={words.search}
              none={words.noMatch}
              all={words.viewAll}
              labelledBy={title}
            />
          )}
        </Arrive>
      </SettingsBlock>
    </SettingsSection>
  )
}
