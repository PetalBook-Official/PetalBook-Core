// The apps the person has connected (docs/api.md, "AI apps and tokens"): what each can do now and why that is less than
// was chosen, its spaces, and when it ends; each can be made smaller or disconnected. The server answers 404 when it has
// no authorization server: then the section is not there.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { aiApi } from '@/api/ai'
import { api, ApiError } from '@/api/client'
import { keys } from '@/api/hooks'
import type { Grant } from '@/api/types'
import { Few, ListWindow, Pieces, type Entry } from '@/components/ai/Lists'
import { useActs } from '@/components/ai/useActs'
import { appName, usedText } from '@/components/ai/words'
import { FormDialog } from '@/components/people/FormDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { SectionSkeleton } from '@/components/skeletons'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { ScrollDown } from '@/components/ui/scroll-down'
import { tai } from '@/i18n/aiApps'
import { tk } from '@/i18n/tokens'
import { failureText } from '@/lib/failure'
import { fold } from '@/lib/spaceList'
import { useOwnToast } from '@/lib/ownToast'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { shortDate } from '@/lib/time'
import { SettingsSection } from './SettingsParts'

const words = tai.mine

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
    badge: g.reason === 'app_not_allowed' ? tai.admin.notAllowed : tai.levels[g.effective],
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
  // No authorization server here: nothing to show, and nothing to explain. With AI apps off nothing new is connected:
  // with none to disconnect either, there is nothing to say. The room that was held closes then.
  const none = list.isError
    ? list.error instanceof ApiError && list.error.status === 404
    : off && list.isSuccess && grants.length === 0
  const dialog = changing && <Change grant={changing} changed={changed} onClose={() => setChanging(null)} />
  const body = list.isPending ? (
    <SectionSkeleton rows={1} />
  ) : none ? null : (
    <SettingsSection
      title={words.title}
      description={off ? words.off : undefined}
      actions={
        grants.length > 1 ? (
          <RowMenu
            label={tai.actionsFor(words.title)}
            actions={[
              {
                label: words.disconnectAll,
                destructive: true,
                onSelect: () =>
                  void page.act(
                    { title: words.confirmAll, text: words.again, discard: words.disconnectAll },
                    () => aiApi.disconnectMine(),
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
          {`${tai.loadFailed}: ${list.error.message}`}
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
      search={{ value: q, onChange: setQ, label: tai.admin.searchApps }}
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
      aiApi.narrowGrant(grant.id, {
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
      cancel={tai.cancel}
      submit={words.save}
      busy={save.isPending}
      disabled={(!fewer && !less) || spaces.size === 0}
      onSubmit={() => save.mutate()}
      error={error || (spaces.size === 0 ? words.keepOne : '')}
      slot="ai-change"
    >
      {grant.access === 'write' && (
        <div className="grid gap-1.5">
          <Label htmlFor="ai-change-access">{words.access}</Label>
          <NativeSelect
            id="ai-change-access"
            value={access}
            onChange={(e) => setAccess(e.target.value as Grant['access'])}
          >
            <option value="write">{tai.levels.write}</option>
            <option value="read">{tai.levels.read}</option>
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
