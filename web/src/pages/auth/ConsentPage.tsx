import { ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/api/hooks'
import { readsOnly } from '@/lib/access'
import { useSearchParams } from 'react-router'
import { api, ApiError } from '@/api/client'
import type { ThirdPartyReason, ConsentInfo, TokenAccess } from '@/api/types'
import { AuthBars } from '@/components/auth/AuthFallback'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { useNotice } from '@/lib/useNotice'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { t } from '@/i18n'
import { oa } from '@/i18n/oauth'
import { ttp } from '@/i18n/thirdParty'
import { Switch } from '@/components/ui/switch'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { ScrollDown } from '@/components/ui/scroll-down'

// Where the browser goes when the person has decided: the client's own address
// (a code, or an error), which the server built.
const leaveTo = (url: string) => window.location.assign(url)

// Why something cannot be chosen; a reason a request does not give is read as the plain one.
const why = (reason: ThirdPartyReason) =>
  (ttp.consent.reasons as Partial<Record<ThirdPartyReason, string>>)[reason] ?? ttp.consent.reasons.third_party_off

// The pale blocks of the page and a row in one, as in the settings.
const BLOCK = 'min-w-0 rounded-xl bg-muted/60 py-1 text-sm'
const ROW = 'flex min-h-10 min-w-0 items-center justify-between gap-4 px-3 pointer-coarse:min-h-11'

// How many spaces are shown before "View all".
const FEW = 3

// The page an MCP client sends the person to. It shows who asks and where the
// answer goes, and lets the person pick the spaces and the access; the server
// holds the request, so the address carries only its id.
export default function ConsentPage({ leave = leaveTo }: { leave?: (url: string) => void }) {
  const [params] = useSearchParams()
  const req = params.get('req') ?? ''
  const info = useQuery({
    queryKey: ['oauth-consent', req],
    queryFn: ({ signal }) => api.consent(req, signal),
    enabled: req !== '',
    retry: false,
    // A request is seen once, then decided: nothing to refresh behind the person's back.
    staleTime: Infinity,
    gcTime: 0,
  })
  const gone = req === '' || (info.isError && info.error instanceof ApiError && info.error.status === 404)
  if (gone) {
    return (
      <AuthLayout title={oa.consent.title}>
        <FormNotice>{oa.consent.expired}</FormNotice>
      </AuthLayout>
    )
  }
  if (info.isPending) {
    return (
      <AuthLayout title={oa.consent.title} intro={oa.consent.loading} step="loading">
        <AuthBars />
      </AuthLayout>
    )
  }
  if (info.isError) {
    return (
      <AuthLayout title={oa.consent.title}>
        <ErrorState
          message={t.fmt.labeled(oa.consent.loadFailed, info.error.message)}
          error={info.error}
          onRetry={() => void info.refetch()}
        />
      </AuthLayout>
    )
  }
  return <ConsentForm req={req} info={info.data} leave={leave} reread={() => void info.refetch()} />
}

function ConsentForm({
  req,
  info,
  leave,
  reread,
}: {
  req: string
  info: ConsentInfo
  leave: (url: string) => void
  reread: () => void
}) {
  const viewer = readsOnly(useSession().data?.user)
  const canWrite = info.scopes.includes('write') && !viewer
  const [wanted, setAccess] = useState<TokenAccess>('read')
  // Only the personal space is ticked to start with: the common wish, and a safe one.
  // A grant is bound to one organization (or the personal home) and reaches only its spaces: the choice comes first,
  // and the spaces offered are that place's. A person of one place is not asked.
  const [tenant, setTenant] = useState(() => {
    const open = (p: ConsentInfo['tenants'][number]) => p.enabled && p.access !== 'off'
    const first = info.tenants.find((p) => p.id === info.tenant)
    return first && open(first) ? info.tenant : (info.tenants.find(open)?.id ?? info.tenant)
  })
  // What the place chosen leaves: what cannot be chosen is shown with its reason.
  const place = info.tenants.find((p) => p.id === tenant)
  const most = place?.access ?? 'write'
  const writable = most === 'write'
  const access: TokenAccess = writable ? wanted : 'read'
  const days = place ? place.maxDays : info.maxDays
  // An app that no place takes: there is nothing to choose.
  const refused = info.tenants.length > 0 && info.tenants.every((p) => p.reason === 'app_not_allowed')
  const [picked, setPicked] = useState<Set<string> | null>(null)
  // The person's own first. Only a few are shown until all are asked for: most connections need one.
  const offered = info.spaces.filter((s) => s.tenant === tenant).sort((a, b) => Number(b.personal) - Number(a.personal))
  const [all, setAll] = useState(false)
  const few = offered.length > FEW + 1 ? offered.slice(0, FEW) : offered
  const list = useLongList(offered, (s) => s.name)
  // A space the person may not export, or that takes no third-party apps, is shown and cannot be chosen.
  const open = offered.filter((s) => s.canExport && s.access !== 'off')
  const chosen = new Set(open.filter((s) => picked?.has(s.id) ?? s.personal).map((s) => s.id))
  const [busy, setBusy] = useState<'allow' | 'deny' | null>(null)
  const [left, setLeft] = useState(false)
  const { text: error, attempt, stale, say: setError, hold, settle } = useNotice()
  const [problem, setProblem] = useState('')
  const messageRef = useRef<HTMLParagraphElement>(null)

  // Why a space cannot be chosen, or gives less than the place does.
  const spaceNote = (s: ConsentInfo['spaces'][number]) => {
    if (!s.canExport) return oa.consent.noExport
    if (s.access === 'off' || (s.access === 'read' && writable && canWrite))
      return why(s.reason ?? (s.access === 'off' ? 'third_party_off' : 'third_party_read'))
    return ''
  }

  const toggle = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  const decide = async (approve: boolean) => {
    if (busy) return
    setProblem('')
    if (approve && chosen.size === 0) {
      setError('')
      setProblem(oa.consent.spaceRequired)
      return
    }
    hold()
    setBusy(approve ? 'allow' : 'deny')
    try {
      const { redirect } = await api.decideConsent(
        approve
          ? {
              req,
              approve: true,
              spaces: [...chosen],
              access: canWrite ? access : 'read',
              tenant,
            }
          : { req, approve: false },
      )
      settle()
      setLeft(true)
      leave(redirect)
      return
    } catch (e) {
      let said = e instanceof ApiError ? (e.code === 'not_found' ? oa.consent.expired : e.message) : oa.consent.failed
      if (e instanceof ApiError && e.code === 'export_forbidden') {
        // The rule changed since the request was read: name the space, and read the request again.
        const id = (e.body as { space?: string } | undefined)?.space
        const refused = info.spaces.find((s) => s.id === id)
        if (refused) said = oa.consent.notExportable(refused.name)
        reread()
      }
      setError(said)
      setTimeout(() => messageRef.current?.focus(), 0)
    }
    setBusy(null)
  }

  if (refused)
    return (
      <AuthLayout title={ttp.consent.cannot(info.client.name)} intro={ttp.consent.notAllowed}>
        <div className="flex min-w-0 flex-col gap-4">
          <FormNotice focusRef={messageRef} attempt={attempt} stale={stale}>
            {error}
          </FormNotice>
          <Button
            type="button"
            variant="outline"
            busy={busy === 'deny' && oa.consent.denying}
            disabled={busy !== null || left}
            onClick={() => void decide(false)}
          >
            {ttp.consent.back}
          </Button>
        </div>
      </AuthLayout>
    )

  // Everything that can be long wraps: the name is whatever the app called itself.
  return (
    <AuthLayout title={oa.consent.titleFor(info.client.name)} intro={oa.consent.intro(info.user.name)}>
      <form
        className="flex w-full min-w-0 flex-col gap-4"
        aria-label={oa.consent.title}
        onSubmit={(e) => {
          e.preventDefault()
          void decide(true)
        }}
        noValidate
      >
        {/* Who asks, as far as it can be known: the name is only what the app says. Where the answer goes is always shown;
            an app that registered itself has no other address. */}
        <div className="grid min-w-0 gap-2 rounded-xl bg-muted/60 p-3 text-sm" data-slot="consent-client">
          <dl className="grid min-w-0 gap-1.5">
            {info.client.host && info.client.host !== info.redirectHost && (
              <div className="flex min-w-0 items-baseline justify-between gap-4">
                <dt className="shrink-0 text-muted-foreground">{oa.consent.clientLabel}</dt>
                <dd className="min-w-0 text-right font-medium break-all">{info.client.host}</dd>
              </div>
            )}
            <div className="flex min-w-0 items-baseline justify-between gap-4">
              <dt className="shrink-0 text-muted-foreground">{oa.consent.redirectLabel}</dt>
              <dd className="min-w-0 text-right font-medium break-all">{info.redirectHost}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">{oa.consent.unknown}</p>
          {info.punycode && (
            <p
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              role="alert"
              data-slot="punycode"
            >
              {oa.consent.punycode}
            </p>
          )}
        </div>

        {info.tenants.length > 1 && (
          <div className="grid min-w-0 gap-1.5" data-slot="consent-tenant">
            <Label htmlFor="consent-tenant">{oa.consent.tenant}</Label>
            <NativeSelect
              id="consent-tenant"
              value={tenant}
              onChange={(e) => {
                setTenant(e.target.value)
                setPicked(null)
                setAll(false)
                list.setQuery('')
                setProblem('')
              }}
              aria-describedby="consent-tenant-help"
            >
              {info.tenants.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.enabled || p.access === 'off'}>
                  {(p.home ? oa.consent.tenantHome : p.name) +
                    (!p.enabled || p.access === 'off' ? oa.consent.tenantOff(why(p.reason ?? 'third_party_off')) : '')}
                </option>
              ))}
            </NativeSelect>
            <p id="consent-tenant-help" className="text-xs text-muted-foreground">
              {oa.consent.tenantHelp}
            </p>
          </div>
        )}

        {/* One place alone and it takes nothing: the reason stands here, as no choice of places shows it. */}
        {most === 'off' ? (
          <p className="text-sm text-muted-foreground">{why(place?.reason ?? 'third_party_off')}</p>
        ) : canWrite ? (
          <div className={BLOCK}>
            <div className={ROW}>
              <Label htmlFor="consent-access" className="shrink-0">
                {oa.consent.access}
              </Label>
              <NativeSelect
                id="consent-access"
                wrapperClassName="-mr-2 w-auto"
                className="border-transparent text-muted-foreground dark:bg-transparent"
                value={access}
                onChange={(e) => setAccess(e.target.value as TokenAccess)}
                aria-describedby="consent-access-help"
              >
                <option value="read">{oa.consent.accessNames.read}</option>
                <option value="write" disabled={!writable}>
                  {oa.consent.accessNames.write}
                </option>
              </NativeSelect>
            </div>
            <div id="consent-access-help" className="px-3 text-xs text-muted-foreground">
              <Reveal open={!writable || access === 'write'}>
                <p className="pb-2">{writable ? oa.consent.writeHelp : why(place?.reason ?? 'third_party_read')}</p>
              </Reveal>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {viewer ? oa.consent.readOnlyAccount : oa.consent.readOnlyAsked}
          </p>
        )}

        <fieldset className="grid min-w-0 gap-1.5">
          <legend className="mb-1 text-sm font-medium">{oa.consent.spaces}</legend>
          {offered.length === 0 ? (
            <p className="text-sm text-muted-foreground">{oa.consent.noSpaces}</p>
          ) : (
            <>
              {all && list.search && (
                <ListSearch value={list.query} onChange={list.setQuery} label={oa.consent.searchSpaces} />
              )}
              <div className={`${BLOCK} empty:hidden`}>
                <ScrollDown both className={all ? 'max-h-64' : ''}>
                  <ul className="min-w-0">
                    {(all ? list.shown : few).map((s) => (
                      <li key={s.id} className="min-w-0">
                        <label className={`${ROW} cursor-pointer has-data-disabled:cursor-default`}>
                          <span className="min-w-0 py-1 break-words">
                            {s.name}
                            {spaceNote(s) && (
                              <span className="block text-xs text-muted-foreground">{spaceNote(s)}</span>
                            )}
                          </span>
                          <Switch
                            checked={chosen.has(s.id)}
                            disabled={!s.canExport || s.access === 'off'}
                            onCheckedChange={() => toggle(s.id)}
                          />
                        </label>
                      </li>
                    ))}
                  </ul>
                </ScrollDown>
                {!all && few.length < offered.length && (
                  <button
                    type="button"
                    className={`${ROW} w-full cursor-pointer rounded-xl text-left text-muted-foreground outline-none hover:bg-foreground/[0.03] keys:focus-visible:ring-2 keys:focus-visible:ring-ring/50`}
                    onClick={() => setAll(true)}
                  >
                    {oa.consent.allSpaces(offered.length)}
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                  </button>
                )}
              </div>
              {all && <ListEnd none={list.none} next={0} onMore={list.showMore} />}
            </>
          )}
          {offered.length > 0 && open.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {offered.every((s) => !s.canExport) ? oa.consent.noneExport : ttp.consent.nothing}
            </p>
          )}
          {days != null && <p className="text-xs text-muted-foreground">{ttp.consent.lasts(days)}</p>}
          <Reveal open={problem !== ''}>
            <p className="text-xs text-destructive" role="alert">
              {problem}
            </p>
          </Reveal>
        </fieldset>

        <FormNotice focusRef={messageRef} attempt={attempt} stale={stale}>
          {error}
        </FormNotice>
        <FormNotice tone="info">{left ? oa.consent.going : ''}</FormNotice>
        <div className="grid grid-cols-2 gap-3">
          <Button
            type="button"
            variant="outline"
            className="min-h-10"
            busy={busy === 'deny' && oa.consent.denying}
            disabled={busy !== null || left}
            onClick={() => void decide(false)}
          >
            {oa.consent.deny}
          </Button>
          <Button
            type="submit"
            className="min-h-10"
            busy={busy === 'allow' && oa.consent.allowing}
            disabled={busy !== null || left || open.length === 0}
          >
            {oa.consent.allow}
          </Button>
        </div>
        <p className="text-center text-xs text-balance text-muted-foreground">{oa.consent.manage}</p>
      </form>
    </AuthLayout>
  )
}
