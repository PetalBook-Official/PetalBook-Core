// A space's own say about third-party apps (docs/api.md, "Third-party apps and tokens"): what they may do here, which is at most what the
// site and the organization leave, and the apps that reach the space, each of which can be taken out of it.

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plug } from 'lucide-react'
import { THIRD_PARTY_PAGE, thirdPartyApi, thirdPartyKeys, useSpaceThirdParty, useSpaceGrants } from '@/api/thirdParty'
import type { AccessLevel, SpaceGrant, SpaceThirdParty } from '@/api/types'
import { ListWindow, Pieces, type Entry } from '@/components/thirdParty/Lists'
import { useActs } from '@/components/thirdParty/useActs'
import { appName, usedText } from '@/components/thirdParty/words'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { ttp } from '@/i18n/thirdParty'
import { failureText } from '@/lib/failure'
import { useOwnToast } from '@/lib/ownToast'
import { isOn, spacePlace, useOrgPlace, usePresence } from '@/lib/known'
import { hasChoice, useLeavesOutHeld } from '@/lib/siteLimit'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsLine, SettingsUnder } from './SettingsParts'

const words = ttp.space
const LEVELS: AccessLevel[] = ['off', 'read', 'write']

export function SpaceThirdPartySection({ space }: { space: string }) {
  const query = useSpaceThirdParty(space)
  const qc = useQueryClient()
  const own = useOwnToast()
  const [listed, setListed] = useState(false)
  // Once the window of the apps was opened the section stays for this visit: taking the last app out must not take the
  // window with it.
  const [seen, setSeen] = useState(false)
  const none = useRef<HTMLSpanElement>(null)
  // Likewise once something was chosen here: the choice that leaves one must not take the row from under the finger.
  const [saved, setSaved] = useState(false)
  const save = useMutation({
    mutationFn: (value: AccessLevel | null) => thirdPartyApi.putSpaceAccess(space, value),
    onMutate: () => setSaved(true),
    onSuccess: (next) => qc.setQueryData(thirdPartyKeys.space(space), next),
    onError: (e) => {
      own.error(failureText(e))
      void query.refetch()
    },
  })
  const leaveOut = useLeavesOutHeld()
  // What can still be chosen. Under a lock of the layers above, a space's own value can only be taken away.
  const open = (a: SpaceThirdParty['access']) =>
    LEVELS.filter((l) => (a.locked ? l === a.effective || l === a.max : LEVELS.indexOf(l) <= LEVELS.indexOf(a.max)))
  // For who is not told of what is held above (lib/siteLimit): the row while there is something to choose, and the
  // apps that reach the space, which can be taken out whatever is held above. With neither, nothing.
  const row = (a: SpaceThirdParty['access']) => !leaveOut || hasChoice(open(a))
  const there = (d: SpaceThirdParty) => row(d.access) || d.grants > 0
  const known = usePresence(
    'spaceThirdParty',
    query.data && there(query.data),
    spacePlace(useOrgPlace(), space),
    query.error,
  )
  // The way to the window is gone with the last app: the focus goes to what says so.
  const close = () => {
    setListed(false)
    // After the window has given the focus back, to whatever is left of where it came from.
    setTimeout(() => none.current?.focus(), 100)
  }
  // A server that has no such thing, or does not answer: the row is not there. Its room is kept where it was the last time.
  if (!query.data) return query.isPending && isOn(known) ? <SectionSkeleton rows={1} /> : null
  if (!there(query.data) && !seen && !saved) return null
  const { access, grants } = query.data
  const choices = open(access)
  const choosing = row(access) || saved
  const show = () => {
    setSeen(true)
    setListed(true)
  }
  const noApps = (
    <span ref={none} tabIndex={-1} className="rounded-sm outline-none">
      {words.noApps}
    </span>
  )
  return (
    <div data-slot="space-third-party">
      {choosing ? (
        <SettingsLine
          title={words.title}
          headingId="space-third-party-title"
          value={ttp.levels[access.effective]}
          panel={
            <>
              <Segmented
                label={words.level}
                value={access.effective}
                disabled={save.isPending}
                // The most there is limits nothing of the space's own: it follows the layers above again.
                onChange={(v) => v !== access.effective && save.mutate(v === access.max ? null : (v as AccessLevel))}
                options={(leaveOut ? choices : LEVELS).map((l) => ({
                  value: l,
                  label: ttp.levels[l],
                  disabled: !choices.includes(l),
                }))}
                className="self-start bg-background sm:min-w-72"
              />
              {!leaveOut && access.max !== 'write' && <SettingsUnder>{words[access.max][access.by]}</SettingsUnder>}
              {grants === 0 && <p className="text-xs text-muted-foreground">{noApps}</p>}
              {grants > 0 && (
                <div>
                  <Button type="button" variant="outline" onClick={show}>
                    <Plug aria-hidden="true" />
                    {words.apps(grants)}
                  </Button>
                </div>
              )}
            </>
          }
        />
      ) : (
        // Nothing to choose: the row itself is the way to the apps.
        <SettingsLine
          title={words.title}
          headingId="space-third-party-title"
          value={words.apps(grants)}
          onPress={grants > 0 ? show : undefined}
          note={grants === 0 ? noApps : undefined}
        />
      )}
      {listed && <Reaching space={space} people={query.data.people} onClose={close} />}
    </div>
  )
}

// How many people an app's connections to the space are, over all the pages of them.
async function peopleOf(space: string, app: string) {
  const people = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await thirdPartyApi.spaceGrants(space, { app, cursor, limit: THIRD_PARTY_PAGE * 4 })
    for (const g of page.items) people.add(g.owner.id)
    cursor = page.next || undefined
  } while (cursor)
  return people.size
}

function Reaching({ space, people, onClose }: { space: string; people: number; onClose: () => void }) {
  const [q, setQ] = useState('')
  const query = useSpaceGrants(space, q.trim())
  const qc = useQueryClient()
  const { act, question } = useActs(() => qc.invalidateQueries({ queryKey: thirdPartyKeys.space(space) }))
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
      () => thirdPartyApi.removeFromSpace(space, { app: g.app }),
      words.removed,
    )
  }

  const entries: Entry[] = items.map((g) => ({
    key: g.id,
    slot: 'space-grant',
    name: `${g.client.name} · ${g.owner.name}`,
    title: g.client.name,
    badge: ttp.levels[g.effective],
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
            () => thirdPartyApi.removeFromSpace(space, { id: g.id }),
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
                () => thirdPartyApi.removeFromSpace(space, { all: true }),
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
