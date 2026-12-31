// The apps the person has connected (docs/api.md, "Third-party apps and tokens"): what each can do now and why that is less than
// was chosen, its spaces, and when it ends; each can be made smaller or disconnected. The server answers 404 when it has
// no authorization server: then the section is not there.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { thirdPartyApi } from '@/api/thirdParty'
import { api, ApiError } from '@/api/client'
import { keys } from '@/api/hooks'
import type { Grant } from '@/api/types'
import { Few, ListWindow, Pieces, type Entry } from '@/components/thirdParty/Lists'
import { useActs } from '@/components/thirdParty/useActs'
import { appName, usedText } from '@/components/thirdParty/words'
import { FormDialog } from '@/components/people/FormDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { SectionSkeleton } from '@/components/skeletons'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { ScrollDown } from '@/components/ui/scroll-down'
import { ttp } from '@/i18n/thirdParty'
import { tk } from '@/i18n/tokens'
import { failureText } from '@/lib/failure'
import { isOn, useOrgPlace, usePresence } from '@/lib/known'
import { fold } from '@/lib/spaceList'
import { useOwnToast } from '@/lib/ownToast'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { shortDate } from '@/lib/time'
import { SettingsSection } from './SettingsParts'

const words = ttp.mine

// How many space names a row has before it counts the rest.
const NAMED = 3

const spacePieces = (g: Grant) => {
  const names = g.spaces.map((s) => ({ text: s.name || tk.gone, name: true }))
  const shown = names.length > NAMED + 1 ? names.slice(0, NAMED) : names
  const rest = names.length - shown.length
  return rest > 0 ? [...shown, ` +${rest}`] : shown
}

export default function GrantsSection({ off = false }: { off?: boolean }) {
  const qc = useQueryClient()
  const list = useQuery({
    queryKey: keys.grants,
    queryFn: ({ signal }) => api.grants(signal),
    staleTime: 15_000,
    retry: false,
  })
  const changed = () => qc.invalidateQueries({ queryKey: keys.grants })
  const page = useActs(changed)
  const [all, setAll] = useState(false)
  const [changing, setChanging] = useState<Grant | null>(null)

  const entry = (g: Grant, act = page.act): Entry => ({
    key: g.id,
    slot: 'grant-item',
    name: g.client.name,
    title: g.client.name,
    // An app that is refused by name says so in the badge alone.
    badge: g.reason === 'app_not_allowed' ? ttp.admin.notAllowed : ttp.levels[g.effective],
    under: (
      <>
        {g.reason && g.reason !== 'app_not_allowed' && <span className="block">{words.reasons[g.reason]}</span>}
        {g.needsRemake && <span className="block">{tk.needsRemakeHelp}</span>}
        <Pieces pieces={spacePieces(g)} join={words.join} />
        <Pieces
          pieces={[
            { text: appName(g.app), name: true },
            usedText(g.lastUsed),
            g.ends && words.ends(shortDate(new Date(g.ends))),
          ]}
        />
      </>
    ),
    actions: [
      // Only fewer spaces or reading only: with one space read only there is nothing to take away.
      ...(g.access === 'write' || g.spaces.length > 1 ? [{ label: words.change, onSelect: () => setChanging(g) }] : []),
      {
        label: words.disconnect,
        destructive: true,
        onSelect: () =>
          void act(
            { title: words.confirmOne(g.client.name), text: words.again, discard: words.disconnect },
            () => api.revokeGrant(g.id),
            words.disconnected,
          ),
      },
    ],
  })

  const grants = list.data?.grants ?? []
  // No authorization server here: nothing to show, and nothing to explain. With third-party apps off nothing new is
  // connected: the section is there only for one who has a connection, which by the last answer is known from the start.
  const gone = list.error instanceof ApiError && list.error.status === 404
  const kept = usePresence(
    'grants.kept',
    gone ? false : list.data && list.data.grants.length > 0,
    useOrgPlace(),
    list.error,
  )
  const none = gone || (off && !isOn(kept))
  const dialog = changing && <Change grant={changing} changed={changed} onClose={() => setChanging(null)} />
  const body = none ? null : list.isPending ? (
    <SectionSkeleton rows={1} />
  ) : (
    <SettingsSection
      title={words.title}
      description={off ? words.off : undefined}
      actions={
        grants.length > 1 ? (
          <RowMenu
            label={ttp.actionsFor(words.title)}
            actions={[
              {
                label: words.disconnectAll,
                destructive: true,
                onSelect: () =>
                  void page.act(
                    { title: words.confirmAll, text: words.again, discard: words.disconnectAll },
                    () => thirdPartyApi.disconnectMine(),
                    words.disconnected,
                  ),
              },
            ]}
          />
        ) : undefined
      }
    >
      {list.isError ? (
        <p className="text-sm text-destructive" role="alert">
          {`${ttp.loadFailed}: ${list.error.message}`}
        </p>
      ) : (
        <>
          {grants.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{words.none}</p>}
          <Few
            entries={grants.map((g) => entry(g))}
            label={words.title}
            total={grants.length}
            more={false}
            onViewAll={() => setAll(true)}
          />
        </>
      )}
      {all && (
        <AllGrants grants={grants} entry={entry} changed={changed} onClose={() => setAll(false)}>
          {dialog}
        </AllGrants>
      )}
      {!all && dialog}
      {page.question}
    </SettingsSection>
  )
  return <Reveal open={!none}>{body}</Reveal>
}

function AllGrants({
  grants,
  entry,
  changed,
  onClose,
  children,
}: {
  grants: Grant[]
  entry: (g: Grant, act: ReturnType<typeof useActs>['act']) => Entry
  changed: () => unknown
  onClose: () => void
  children: React.ReactNode
}) {
  const { act, question } = useActs(changed)
  const [q, setQ] = useState('')
  const found = fold(q.trim())
  const shown = grants.filter((g) => [g.client.name, appName(g.app)].some((x) => fold(x).includes(found)))
  return (
    <ListWindow
      title={words.title}
      onClose={onClose}
      search={{ value: q, onChange: setQ, label: ttp.admin.searchApps }}
      // The person's own come in one answer: there are no more pages.
      query={{
        isPending: false,
        isError: false,
        error: null,
        hasNextPage: false,
        isFetchingNextPage: false,
        fetchNextPage: () => undefined,
        refetch: changed,
      }}
      entries={shown.map((g) => entry(g, act))}
      empty={words.none}
    >
      {question}
      {children}
    </ListWindow>
  )
}

// Making a connection smaller: reading only, or fewer of its spaces. More needs the app to be authorized again.
function Change({ grant, changed, onClose }: { grant: Grant; changed: () => unknown; onClose: () => void }) {
  const own = useOwnToast()
  const [access, setAccess] = useState(grant.access)
  const [spaces, setSpaces] = useState(() => new Set(grant.spaces.map((s) => s.id)))
  const [error, setError] = useState('')
  const fewer = spaces.size < grant.spaces.length
  const less = access !== grant.access
  const save = useMutation({
    mutationFn: () =>
      thirdPartyApi.narrowGrant(grant.id, {
        ...(less ? { access: 'read' as const } : {}),
        ...(fewer ? { spaces: [...spaces] } : {}),
      }),
    onSuccess: async () => {
      own.success(words.saved)
      await changed()
      onClose()
    },
    onError: (e) => setError(failureText(e)),
  })
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={words.changeTitle(grant.client.name)}
      description={words.changeHelp}
      cancel={ttp.cancel}
      submit={words.save}
      busy={save.isPending}
      disabled={(!fewer && !less) || spaces.size === 0}
      onSubmit={() => save.mutate()}
      error={error || (spaces.size === 0 ? words.keepOne : '')}
      slot="third-party-change"
    >
      {grant.access === 'write' && (
        <div className="grid gap-1.5">
          <Label htmlFor="third-party-change-access">{words.access}</Label>
          <NativeSelect
            id="third-party-change-access"
            value={access}
            onChange={(e) => setAccess(e.target.value as Grant['access'])}
          >
            <option value="write">{ttp.levels.write}</option>
            <option value="read">{ttp.levels.read}</option>
          </NativeSelect>
        </div>
      )}
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">{words.spaces}</legend>
        <ScrollDown as="ul" className="grid max-h-56 gap-0.5">
          {grant.spaces.map((s) => (
            <li key={s.id}>
              <label className={`${CHECK_LABEL} gap-2 text-sm`}>
                <Checkbox
                  className={CHECK_LINE}
                  checked={spaces.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(spaces)
                    if (e.target.checked) next.add(s.id)
                    else next.delete(s.id)
                    setSpaces(next)
                  }}
                />
                <span className="min-w-0 break-words">{s.name || tk.gone}</span>
              </label>
            </li>
          ))}
        </ScrollDown>
      </fieldset>
    </FormDialog>
  )
}
