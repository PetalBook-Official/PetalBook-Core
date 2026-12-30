// Finding people or groups by name and ticking several, as the dialogs that add them do.

import { useState, type ClipboardEvent } from 'react'
import { useGroupSearch } from '@/api/hooks'
import { usePeopleSearch, type PeopleScope, type PersonRef } from '@/api/people'
import { Spinner } from '@/components/common'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Arrive, Reveal } from '@/components/ui/motion'
import { useDebounced } from '@/lib/useDebounced'
import { useHomeSearch } from '@/lib/features'
import { tbl } from '@/i18n/blocking'
import { tp } from '@/i18n/people'
import { addressesIn, splitAddresses } from '@/lib/addresses'
import { Address } from './Address'
import { Chosen } from './Chosen'
import { addressPickId, type Adding } from './inviteRules'
import { ScrollDown } from '@/components/ui/scroll-down'

// Something to pick: a person (by username, which is what a batch names) or a group (by id).
export interface Pick {
  id: string
  label: string
  sub?: string
  // What the add action is given for it.
  key: string
  // The label is an e-mail address, cut so that its domain stays.
  address?: boolean
  group?: boolean
}

export interface Found {
  items: Pick[]
  // Enough is typed to look for.
  enough: boolean
  pending: boolean
  error: boolean
}

// A whole "@name" or address is one account, and each time it is looked for counts: the typing rests longer first.
const REST = 250
const REST_WHOLE = 800

const addressPick = (a: string): Pick => ({
  id: addressPickId(a),
  key: a,
  label: a,
  sub: tbl.members.inviteThis,
  address: true,
})

// Where an address is invited, a whole one is offered at once and nothing is asked about it, also not about the part of
// one while it is typed.
function usePicks(
  kind: 'people' | 'groups',
  q: string,
  scope?: PeopleScope,
  home = false,
  invites = false,
): Found & { partial: boolean } {
  const addresses = invites ? addressesIn(q) : []
  const addressing = (text: string) => invites && text.indexOf('@') > 0
  const local = addresses.length > 0 || addressing(q.trim())
  const whole = home && q.includes('@')
  const text = useDebounced(q.trim(), whole ? REST_WHOLE : REST)
  const asks = kind === 'people' && !(home && text === '@') && !local && !addressing(text)
  const people = usePeopleSearch(text, asks, scope)
  const groups = useGroupSearch(text, kind === 'groups')
  const enough = [...text].length >= (kind === 'people' ? (home && text.startsWith('@') ? 3 : 2) : 1)
  const query = kind === 'people' ? people : groups
  const items: Pick[] = !enough
    ? []
    : kind === 'people'
      ? (people.data?.people ?? []).map((p: PersonRef) => ({
          id: p.id,
          key: p.username,
          label: p.name,
          sub: p.username,
        }))
      : (groups.data?.groups ?? []).map((g) => ({ id: g.id, key: g.id, label: g.name, group: true }))
  if (local)
    return {
      items: addresses.map(addressPick),
      enough: addresses.length > 0,
      pending: false,
      error: false,
      partial: addresses.length === 0,
    }
  const pending = enough && query.isFetching && items.length === 0
  return { items, enough, pending, error: enough && query.isError, partial: false }
}

// The search and its answers, with a box to tick at each.
export function PickBody({
  kind,
  selected,
  setSelected,
  excluded,
  scope,
  label = kind === 'people' ? tp.searchPeople : tp.searchGroups,
  invite,
}: {
  kind: 'people' | 'groups'
  selected: Map<string, Pick>
  setSelected: (m: Map<string, Pick>) => void
  excluded: ReadonlySet<string>
  scope?: PeopleScope
  label?: string
  // Set where addresses are invited too.
  invite?: Adding
}) {
  const [q, setQ] = useState('')
  const people = kind === 'people'
  // In the personal home who is listed follows a setting, which is told there only.
  const setting = useHomeSearch()
  const home = people && !scope?.group ? setting : undefined
  const invites = people && !!invite
  const found = usePicks(kind, q, scope, !!home, invites)
  const picker = tbl.picker
  const help = !home ? (people ? tp.tenantOnly : '') : invites ? picker[`${home}Invite`] : picker[home]
  return (
    <PickList
      {...{ q, setQ, found, selected, setSelected, excluded, help }}
      fromAddress={invites ? addressPick : undefined}
      label={invites ? tbl.members.field : label}
      placeholder={
        invites ? picker.placeholderInvite : people ? tp.searchPeoplePlaceholder : tp.searchGroupsPlaceholder
      }
      start={found.partial ? tbl.members.wholeAddress : people ? tp.minChars : tp.typeToSearch}
    />
  )
}

// The same for whatever is looked for: the caller finds it.
export function PickList({
  label,
  placeholder,
  help = '',
  start,
  none = tp.noResult,
  failed = tp.searchFailed,
  q,
  setQ,
  found,
  selected,
  setSelected,
  excluded,
  fromAddress,
}: {
  label: string
  placeholder?: string
  help?: string
  // In place of the answers: before enough is typed, when nothing is found, and when it could not be asked.
  start: string
  none?: string
  failed?: string
  q: string
  setQ: (q: string) => void
  found: Found
  selected: Map<string, Pick>
  setSelected: (m: Map<string, Pick>) => void
  excluded: ReadonlySet<string>
  // Set where addresses can be invited: what a pasted one is chosen as.
  fromAddress?: (address: string) => Pick
}) {
  // What the last paste chose and left out.
  const [pasted, setPasted] = useState<{ chosen: number; left: number } | null>(null)
  if (pasted && selected.size === 0 && pasted.chosen > 0) setPasted(null)
  // Several addresses pasted at once are chosen at once. What is no address stays in the field.
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!fromAddress || addressesIn(text).length < 2) return
    e.preventDefault()
    const { selectionStart, selectionEnd, value } = e.currentTarget
    const from = selectionStart ?? value.length
    const to = selectionEnd ?? value.length
    const { addresses, rest } = splitAddresses(`${value.slice(0, from)} ${text} ${value.slice(to)}`)
    const picks = addresses.map(fromAddress)
    const taken = picks.filter((p) => !excluded.has(p.id))
    setSelected(new Map([...selected, ...taken.map((p) => [p.id, p] as const)]))
    setPasted({ chosen: taken.length, left: picks.length - taken.length })
    setQ(rest)
  }
  const toggle = (p: Pick) => {
    const next = new Map(selected)
    if (next.has(p.id)) next.delete(p.id)
    else next.set(p.id, p)
    setSelected(next)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="add-people-search">{label}</Label>
        <Input
          id="add-people-search"
          autoFocus
          type="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={placeholder}
          value={q}
          onChange={(e) => {
            setPasted(null)
            setQ(e.target.value)
          }}
          onPaste={paste}
        />
        <div aria-live="polite">
          <Reveal open={!!pasted}>
            {pasted && (
              <p className="text-xs break-words" data-slot="pasted">
                {tp.pasted(pasted.chosen)}
                {pasted.left > 0 && tp.pastedInvited(pasted.left)}
              </p>
            )}
          </Reveal>
        </div>
        {help && <p className="text-xs break-words text-muted-foreground">{help}</p>}
      </div>
      {/* Once somebody is chosen an empty box of answers only takes the room. */}
      <Reveal open={q.trim() !== '' || selected.size === 0}>
        <div className="min-h-24 rounded-lg border" aria-live="polite" data-slot="pick-answers">
          <Arrive
            waiting={
              found.enough &&
              !found.error &&
              found.pending && (
                <div className="p-3">
                  <Spinner />
                </div>
              )
            }
          >
            {!found.enough ? (
              <p className="p-3 text-sm text-muted-foreground">{start}</p>
            ) : found.error ? (
              <p className="p-3 text-sm text-destructive">{failed}</p>
            ) : found.items.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">{none}</p>
            ) : (
              <ScrollDown as="ul" className="max-h-[min(14rem,40dvh)] divide-y divide-border/60">
                {found.items.map((p) => {
                  const already = excluded.has(p.id)
                  return (
                    <li key={p.id}>
                      <label
                        className={`flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm ${already ? 'opacity-60' : 'hover:bg-muted/50'}`}
                      >
                        <Checkbox
                          checked={already || selected.has(p.id)}
                          disabled={already}
                          onChange={() => toggle(p)}
                        />
                        <span className="min-w-0 flex-1">
                          {p.address ? (
                            <Address value={p.label} />
                          ) : (
                            <span className="block truncate font-medium">{p.label}</span>
                          )}
                          {p.sub && <span className="block truncate text-xs text-muted-foreground">{p.sub}</span>}
                        </span>
                        {already && (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {p.address ? tbl.members.alreadyInvited : tp.alreadyIn}
                          </span>
                        )}
                      </label>
                    </li>
                  )
                })}
              </ScrollDown>
            )}
          </Arrive>
        </div>
      </Reveal>
      <Reveal open={selected.size > 0}>
        <Chosen selected={selected} onRemove={toggle} onClear={() => setSelected(new Map())} />
      </Reveal>
    </div>
  )
}
