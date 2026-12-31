// A space's own say about AI apps (docs/api.md, "AI apps and tokens"): what they may do here, which is at most what the
// site and the organization leave, and the apps that reach the space, each of which can be taken out of it.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plug } from 'lucide-react'
import { AI_PAGE, aiApi, aiKeys, useSpaceAI, useSpaceGrants } from '@/api/ai'
import type { AccessLevel, SpaceGrant } from '@/api/types'
import { ListWindow, Pieces, type Entry } from '@/components/ai/Lists'
import { useActs } from '@/components/ai/useActs'
import { appName, usedText } from '@/components/ai/words'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { tai } from '@/i18n/aiApps'
import { failureText } from '@/lib/failure'
import { useOwnToast } from '@/lib/ownToast'
import { SettingsRow, SettingsSection } from './SettingsParts'

const words = tai.space
const LEVELS: AccessLevel[] = ['off', 'read', 'write']

export function SpaceAISection({ space }: { space: string }) {
  const query = useSpaceAI(space)
  const qc = useQueryClient()
  const own = useOwnToast()
  const [open, setOpen] = useState(false)
  const save = useMutation({
    mutationFn: (value: AccessLevel | null) => aiApi.putSpaceAccess(space, value),
    onSuccess: (next) => qc.setQueryData(aiKeys.space(space), next),
    onError: (e) => {
      own.error(failureText(e))
      void query.refetch()
    },
  })
  // A server that has no such thing, or does not answer: the row is not there.
  if (!query.data) return null
  const { access, grants } = query.data
  const most = LEVELS.indexOf(access.max)
  return (
    <div data-slot="space-ai">
      <SettingsSection title={words.title} id="space-ai-title">
        <div>
          <SettingsRow title={words.level}>
            <Segmented
              label={words.level}
              value={access.effective}
              disabled={save.isPending}
              // The most there is limits nothing of the space's own.
              onChange={(v) => v !== access.effective && save.mutate(v === 'write' ? null : (v as AccessLevel))}
              options={LEVELS.map((l, i) => ({ value: l, label: tai.levels[l], disabled: i > most }))}
              className="sm:min-w-72"
            />
          </SettingsRow>
          {access.max !== 'write' && (
            <p className="-mt-2 text-xs text-muted-foreground">{words[access.max][access.by]}</p>
          )}
        </div>
        {grants > 0 ? (
          <div>
            <Button type="button" variant="outline" onClick={() => setOpen(true)}>
              <Plug aria-hidden="true" />
              {words.apps(grants)}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{words.noApps}</p>
        )}
      </SettingsSection>
      {open && <Reaching space={space} people={query.data.people} onClose={() => setOpen(false)} />}
    </div>
  )
}

// How many people an app's connections to the space are, over all the pages of them.
async function peopleOf(space: string, app: string) {
  const people = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await aiApi.spaceGrants(space, { app, cursor, limit: AI_PAGE * 4 })
    for (const g of page.items) people.add(g.owner.id)
    cursor = page.next || undefined
  } while (cursor)
  return people.size
}

function Reaching({ space, people, onClose }: { space: string; people: number; onClose: () => void }) {
  const [q, setQ] = useState('')
  const query = useSpaceGrants(space, q.trim())
  const qc = useQueryClient()
  const { act, question } = useActs(() => qc.invalidateQueries({ queryKey: aiKeys.space(space) }))
  const own = useOwnToast()
  const items = query.data?.pages.flatMap((p) => p.items) ?? []

  const removeApp = async (g: SpaceGrant) => {
    let n: number
    try {
      n = await peopleOf(space, g.app)
    } catch (e) {
      own.error(failureText(e))
      return
    }
    await act(
      { title: words.confirmOne(g.client.name), text: words.confirmAppText(n), discard: words.removeOne },
      () => aiApi.removeFromSpace(space, { app: g.app }),
      words.removed,
    )
  }

  const entries: Entry[] = items.map((g) => ({
    key: g.id,
    slot: 'space-grant',
    name: `${g.client.name} · ${g.owner.name}`,
    title: g.client.name,
    badge: tai.levels[g.effective],
    under: (
      <Pieces
        pieces={[
          !!g.owner.name && { text: g.owner.name, name: true },
          { text: appName(g.app), name: true },
          usedText(g.lastUsed),
        ]}
      />
    ),
    actions: [
      {
        label: words.remove,
        destructive: true,
        onSelect: () =>
          void act(
            {
              title: words.confirmOne(g.client.name),
              text: words.confirmOneText(g.owner.name),
              discard: words.removeOne,
            },
            () => aiApi.removeFromSpace(space, { id: g.id }),
            words.removed,
          ),
      },
      { label: words.removeApp, destructive: true, onSelect: () => void removeApp(g) },
    ],
  }))

  return (
    <ListWindow
      title={words.windowTitle}
      onClose={onClose}
      search={{ value: q, onChange: setQ, label: words.search }}
      actions={
        entries.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() =>
              void act(
                { title: words.confirmAll, text: words.confirmAppText(people), discard: words.removeAll },
                () => aiApi.removeFromSpace(space, { all: true }),
                words.removed,
              )
            }
          >
            {words.removeAll}
          </Button>
        )
      }
      query={query}
      entries={entries}
      empty={words.noApps}
    >
      {question}
    </ListWindow>
  )
}
