// Everybody's API tokens, and what revokes them.

import { useState } from 'react'
import { thirdPartyApi, useThirdPartyChanged, useThirdPartyTokens } from '@/api/thirdParty'
import type { AdminToken } from '@/api/types'
import { Few, ListState, ListWindow, Pieces, type Entry } from '@/components/thirdParty/Lists'
import { useActs } from '@/components/thirdParty/useActs'
import { usedText } from '@/components/thirdParty/words'
import { RowMenu } from '@/components/people/RowMenu'
import { useInScope } from '@/lib/scopedClient'
import { ttp } from '@/i18n/thirdParty'
import { tk } from '@/i18n/tokens'
import { shortDate } from '@/lib/time'

const words = ttp.tokens

// How many people have a token that works, over every page: the question before revoking all says it.
async function holders(tenant: string | undefined): Promise<number> {
  const people = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await thirdPartyApi.tokens({ tenant, cursor, limit: 200 })
    for (const x of page.items) if (x.state === 'active') people.add(x.owner.id)
    cursor = page.next || undefined
  } while (cursor)
  return people.size
}

export function TokenList({ tenant, may }: { tenant: string | undefined; may: boolean }) {
  const list = useThirdPartyTokens(tenant)
  const changed = useThirdPartyChanged()
  const inScope = useInScope()
  const page = useActs(changed)
  const [all, setAll] = useState(false)
  const items = list.data?.pages.flatMap((p) => p.items) ?? []

  const entry = (x: AdminToken, act = page.act): Entry => {
    const person = x.owner.name || x.owner.username
    return {
      key: x.id,
      slot: 'third-party-token',
      state: x.state,
      name: x.name,
      title: x.name,
      badge: x.state === 'active' ? undefined : tk.states[x.state],
      under: (
        <Pieces
          pieces={[
            { text: person, name: true },
            tk.accessNames[x.access],
            x.expires ? tk.expiresOn(shortDate(new Date(x.expires))) : tk.neverExpires,
            usedText(x.lastUsed),
          ]}
        />
      ),
      actions:
        may && x.state === 'active'
          ? [
              {
                label: words.revoke,
                destructive: true,
                onSelect: () =>
                  void act(
                    { title: words.confirmOne(x.name), text: words.stops, discard: words.revoke },
                    () => inScope(() => thirdPartyApi.revokeToken(x.id)),
                    words.revoked,
                  ),
              },
              {
                label: words.revokePerson,
                destructive: true,
                onSelect: () =>
                  void act(
                    { title: words.confirmPerson(person), text: words.stops, discard: words.revoke },
                    () => inScope(() => thirdPartyApi.revokeTokens({ user: x.owner.id }, tenant)),
                    words.revoked,
                  ),
              },
            ]
          : [],
    }
  }

  const revokeAll = async () => {
    const people = await inScope(() => holders(tenant)).catch(() => null)
    if (people === null) return
    await page.act(
      { title: words.confirmAll, text: words.confirmAllText(people), discard: words.revokeAll },
      () => inScope(() => thirdPartyApi.revokeTokens({ all: true }, tenant)),
      words.revoked,
    )
  }

  return (
    <div className="grid min-w-0 gap-2" data-slot="third-party-tokens">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{words.list}</h4>
        {may && items.length > 0 && (
          <RowMenu
            label={ttp.actionsFor(words.list)}
            actions={[{ label: words.revokeAll, destructive: true, onSelect: () => void revokeAll() }]}
          />
        )}
      </div>
      <ListState query={list} empty={words.none} count={items.length} />
      <Few
        entries={items.map((x) => entry(x))}
        label={words.list}
        more={list.hasNextPage}
        onViewAll={() => setAll(true)}
      />
      {all && <AllTokens list={list} entry={entry} changed={changed} onClose={() => setAll(false)} />}
      {page.question}
    </div>
  )
}

function AllTokens({
  list,
  entry,
  changed,
  onClose,
}: {
  list: ReturnType<typeof useThirdPartyTokens>
  entry: (x: AdminToken, act: ReturnType<typeof useActs>['act']) => Entry
  changed: () => unknown
  onClose: () => void
}) {
  const { act, question } = useActs(changed)
  return (
    <ListWindow
      title={words.title}
      onClose={onClose}
      query={list}
      entries={(list.data?.pages.flatMap((p) => p.items) ?? []).map((x) => entry(x, act))}
      empty={words.none}
    >
      {question}
    </ListWindow>
  )
}
