// The connected apps: a row for each, the people behind it, and what ends their connections.

import { useDeferredValue, useState } from 'react'
import { thirdPartyApi, useThirdPartyApps, useThirdPartyChanged, useThirdPartyGrants } from '@/api/thirdParty'
import { useInScope } from '@/lib/scopedClient'
import type { AdminGrant, ThirdPartyApp, Disconnected } from '@/api/types'
import { Few, ListState, ListWindow, Pieces, type Entry } from '@/components/thirdParty/Lists'
import { useActs } from '@/components/thirdParty/useActs'
import { appName, usedText } from '@/components/thirdParty/words'
import { RowMenu } from '@/components/people/RowMenu'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { ttp } from '@/i18n/thirdParty'

const words = ttp.admin

const done = (answer: unknown) => {
  const kept = (answer as Disconnected | undefined)?.kept ?? 0
  return kept > 0 ? `${words.disconnected}. ${words.kept(kept)}` : words.disconnected
}

export interface AppsProps {
  tenant: string | undefined
  // May end connections; may change the list of apps as well.
  mayEnd: boolean
  mayBlock: boolean
}

function useAppActs({ tenant }: AppsProps) {
  const changed = useThirdPartyChanged()
  const inScope = useInScope()
  const { act, question } = useActs(changed)
  const send = (input: Parameters<typeof thirdPartyApi.disconnect>[0]) => () =>
    inScope(() => thirdPartyApi.disconnect(input, tenant))
  return { act, question, send, inScope }
}

export function ConnectedApps(props: AppsProps) {
  const { tenant, mayEnd, mayBlock } = props
  const list = useThirdPartyApps(tenant)
  const { act, question, send } = useAppActs(props)
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [everyone, setEveryone] = useState(false)

  const total = list.data?.pages[0]?.total
  const apps = list.data?.pages.flatMap((p) => p.items) ?? []

  const entry = (a: ThirdPartyApp, asks = act): Entry => {
    const name = appName(a.app)
    return {
      key: a.app,
      slot: 'third-party-app',
      name,
      title: name,
      badge: a.allowed ? undefined : words.notAllowed,
      under: (
        <Pieces
          pieces={[
            a.names.length > 0 && { text: a.names.join(ttp.mine.join), name: true },
            ttp.people(a.people),
            usedText(a.lastUsed),
          ]}
        />
      ),
      onOpen: () => setOpen(a.app),
      actions: [
        { label: words.seePeople, onSelect: () => setOpen(a.app) },
        ...(mayEnd
          ? [
              {
                label: words.disconnectEveryone,
                destructive: true,
                onSelect: () =>
                  void asks(
                    { title: words.confirmApp(name), text: words.confirmAppText(a.people), discard: words.disconnect },
                    send({ app: a.app }),
                    done,
                  ),
              },
            ]
          : []),
        ...(mayEnd && mayBlock && a.app !== '' && !a.blockedBy
          ? [
              {
                label: words.block,
                destructive: true,
                onSelect: () =>
                  void asks(
                    {
                      title: words.confirmBlock(name),
                      text: words.confirmBlockText(a.people),
                      discard: words.disconnectAndBlock,
                    },
                    send({ app: a.app, block: true }),
                    done,
                  ),
              },
            ]
          : []),
      ],
    }
  }

  return (
    <SettingsSection
      title={words.connected}
      actions={
        total && total.grants > 0 ? (
          <RowMenu
            label={ttp.actionsFor(words.connected)}
            actions={[
              { label: words.findPerson, onSelect: () => setEveryone(true) },
              ...(mayEnd
                ? [
                    {
                      label: words.disconnectEverything,
                      destructive: true,
                      onSelect: () =>
                        void act(
                          {
                            title: words.confirmAll,
                            text: words.confirmAppText(total.people),
                            discard: words.disconnectAll,
                          },
                          send({ all: true }),
                          done,
                        ),
                    },
                  ]
                : []),
            ]}
          />
        ) : undefined
      }
    >
      <ListState query={list} empty={words.noneConnected} count={apps.length} />
      <Few
        entries={apps.map((a) => entry(a))}
        label={words.connected}
        total={total?.apps}
        more={list.hasNextPage}
        onViewAll={() => setAll(true)}
      />
      {all && (
        <AllApps tenant={tenant} entry={entry} onClose={() => setAll(false)} changed={props}>
          {open !== null && <People {...props} app={open} onClose={() => setOpen(null)} />}
        </AllApps>
      )}
      {!all && open !== null && <People {...props} app={open} onClose={() => setOpen(null)} />}
      {everyone && <People {...props} onClose={() => setEveryone(false)} />}
      {question}
    </SettingsSection>
  )
}

function AllApps({
  tenant,
  entry,
  onClose,
  changed,
  children,
}: {
  tenant: string | undefined
  entry: (a: ThirdPartyApp, asks: ReturnType<typeof useAppActs>['act']) => Entry
  onClose: () => void
  changed: AppsProps
  children: React.ReactNode
}) {
  const [q, setQ] = useState('')
  const list = useThirdPartyApps(tenant, useDeferredValue(q.trim()))
  // Its own question, which lies over this window.
  const { act, question } = useAppActs(changed)
  return (
    <ListWindow
      title={words.connected}
      onClose={onClose}
      search={{ value: q, onChange: setQ, label: words.searchApps }}
      query={list}
      entries={(list.data?.pages.flatMap((p) => p.items) ?? []).map((a) => entry(a, act))}
      empty={words.noneConnected}
    >
      {question}
      {children}
    </ListWindow>
  )
}

// The people behind an app; without one, every connection, to find a person by.
function People({ app, onClose, ...props }: AppsProps & { app?: string; onClose: () => void }) {
  const [q, setQ] = useState('')
  const list = useThirdPartyGrants(props.tenant, app, useDeferredValue(q.trim()))
  const { act, question, send, inScope } = useAppActs(props)

  const entry = (g: AdminGrant): Entry => {
    const person = g.owner.name || g.owner.username
    const name = appName(g.app)
    return {
      key: g.id,
      slot: 'third-party-grant',
      name: person,
      title: person,
      under: (
        <Pieces
          pieces={[
            { text: app === undefined ? name : g.owner.username, name: true },
            ttp.levels[g.effective],
            usedText(g.lastUsed),
          ]}
        />
      ),
      actions: props.mayEnd
        ? [
            {
              label: words.disconnect,
              destructive: true,
              onSelect: () =>
                void act(
                  { title: words.confirmOne(person, name), text: words.again, discard: words.disconnect },
                  app === undefined
                    ? () => inScope(() => thirdPartyApi.disconnectGrant(g.id))
                    : send({ app, user: g.owner.id }),
                  done,
                ),
            },
            {
              label: words.disconnectPerson,
              destructive: true,
              onSelect: () =>
                void act(
                  { title: words.confirmPerson(person), text: words.again, discard: words.disconnect },
                  send({ user: g.owner.id }),
                  done,
                ),
            },
          ]
        : [],
    }
  }

  return (
    <ListWindow
      title={app === undefined ? words.everyone : words.peopleOf(appName(app))}
      onClose={onClose}
      search={{ value: q, onChange: setQ, label: words.searchPeople }}
      query={list}
      entries={(list.data?.pages.flatMap((p) => p.items) ?? []).map(entry)}
      empty={words.noneConnected}
    >
      {question}
    </ListWindow>
  )
}
