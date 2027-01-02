import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { toast } from 'sonner'
import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router'
import { ApiError, api } from '@/api/client'
import { useQuery } from '@tanstack/react-query'
import { useConnectionOwners, useConnections, useCreateSpace, useRecheckOwners } from '@/api/hooks'
import type { ConnectionOwner, GeneralAccess, NewSync, SpaceInfo } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { useFaultInView } from '@/lib/faultInView'
import { Spinner } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { allows, isKnown, MEMBERS_ONLY, sameGeneral } from '@/components/sharing/general'
import { FixedAccess } from '@/components/sharing/GeneralAccess'
import { GeneralSelect } from '@/components/sharing/GeneralSelect'
import { useTenant } from '@/components/layout/TenantProvider'
import { tsh } from '@/i18n/sharing'
import { t } from '@/i18n'
import { useToldByToast } from './useSpaceState'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { tg } from '@/i18n/github'
import { AcceptedServices } from '@/components/settings/GitServices'
import { tm } from '@/i18n/moves'
import { levelOf, ownFirst } from '@/lib/ownLevel'
import { tp } from '@/i18n/pressure'
import { useTold } from '@/lib/kept'
import { isStorageCause, STORAGE_BUDGET_PATH } from '@/lib/storageCause'
import { useReachable } from '@/components/admin/useConsolePath'
import { ts } from '@/i18n/storage'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { Radio } from '@/components/ui/radio'
import { Arrive, Reveal } from '@/components/ui/motion'

// A name for a repository from the name of a space: letters, digits and the few
// marks GitHub keeps; everything else becomes a hyphen. Only a suggestion.
export function repoNameFrom(name: string): string {
  const s = name
    .trim()
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 100)
  return s.toLowerCase().endsWith('.git') ? s.slice(0, -4) : s
}

const repoNameOk = (n: string) =>
  /^[A-Za-z0-9._-]{1,100}$/.test(n) && n !== '.' && n !== '..' && !n.toLowerCase().endsWith('.git')

// What follows a new space: "by address" has no place made yet, so the sync settings open for the address to be given.
export interface NewSpaceThen {
  openSync: boolean
}

// The "where" of the option "other (by address)" and of the organization's own storage target.
// Where attachments can go (the values storage.assets takes), in the order they are offered.
const PLACES = ['space', 'repository', 'bucket'] as const
type Place = (typeof PLACES)[number]
const OTHER = '*address'
const TENANT = '*tenant'
const SITE = '*site'

interface Left {
  fullName: string
  htmlUrl: string
}

// Makes a space: its name and where it is stored: on this server, or synced with a platform the server connects
// to (the owner, name, privacy and description of the place made there for it).
// Mounted only while open, so the form starts empty each time.
export function NewSpaceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (space: SpaceInfo, then?: NewSpaceThen) => void
}) {
  // What the form holds that closing would lose, and whether the space is being made.
  const entered = useRef(false)
  const making = useRef(false)
  const { ask, question } = useQuestion(open)
  const close = async () => {
    if (making.current || (entered.current && !(await ask(t.spaces.discardNew)))) return
    onOpenChange(false)
  }
  return (
    <Dialog
      open={open}
      asks={() => making.current || entered.current}
      onOpenChange={(o) => (o ? onOpenChange(true) : void close())}
    >
      {question}
      {open && (
        <NewSpaceForm
          entered={entered}
          making={making}
          onCancel={() => void close()}
          onClose={() => onOpenChange(false)}
          onCreated={onCreated}
        />
      )}
    </Dialog>
  )
}

function NewSpaceForm({
  entered,
  making,
  onCancel,
  onClose,
  onCreated,
}: {
  entered: RefObject<boolean>
  making: RefObject<boolean>
  onCancel: () => void
  onClose: () => void
  onCreated: (space: SpaceInfo, then?: NewSpaceThen) => void
}) {
  const create = useCreateSpace()
  const connections = useConnections()
  // The platforms a space can be synced to: set up, and able to make a place for it.
  const providers = (connections.data?.providers ?? []).filter((p) => p.configured && p.capabilities.createRepo)
  const [name, setName] = useState('')
  // Where the space is stored, once the person picks: '' is this server, else the id of a provider, OTHER for a plain
  // address given afterwards, or TENANT for the organization's storage target. Until then the default decides.
  const [picked, setWhere] = useState<string | null>(null)
  // What the settings say a new space's attachments do for this person: the default, what they may ask for, and
  // whether a lock (or a rule allowing only one answer) leaves no choice. null until it is read; the box is then hidden.
  const settings = useQuery({
    queryKey: ['settings', 'new-space-assets'],
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const all = (await api.settings(undefined, signal)).settings
      const found = all.find((x) => x.key === 'storage.assets')
      // Where the settings let a new space be stored (storage.mode): the modes allowed, the default, and the ones that
      // cannot be used now. Absent: the server says nothing, and the choice is as before.
      const mode = all.find((x) => x.key === 'storage.mode')
      const modes = mode
        ? {
            default: String(mode.effective),
            allowed: mode.allowed ?? [],
            missing: mode.missing ?? [],
          }
        : undefined
      // Who may open a new space beside its members: the default, and what else may be asked for.
      const shared = all.find((x) => x.key === 'sharing.spaceDefault')
      const sharing = shared
        ? {
            default: shared.effective as GeneralAccess,
            choices: shared.choices ?? [],
            locked: !!shared.locked,
          }
        : undefined
      const level = levelOf(all)
      return found
        ? {
            on: found.effective === 'repository',
            effective: String(found.effective),
            canRepo: !!found.allowed?.includes('repository'),
            // The site's bucket may be asked for: the three places, among those the settings leave.
            places: PLACES.filter((x) => found.allowed?.includes(x)),
            canBucket: !!found.allowed?.includes('bucket'),
            // No choice either when the site allows only a repository of their own without locking it.
            locked: !!found.locked || !found.allowed?.includes('space'),
            modes,
            sharing,
            level,
          }
        : {
            on: false,
            effective: 'space',
            canRepo: true,
            places: [] as Place[],
            canBucket: false,
            locked: false,
            modes,
            sharing,
            level,
          }
    },
  })
  const rule = settings.data
  // Both answers are in, or were refused (the server decides then): until then no place is offered.
  const answered = !settings.isPending && !connections.isPending
  // Only in an organization, and only where there is something to choose.
  const tenant = useTenant()
  const org = tenant.places.find((p) => p.id === tenant.current && !p.home)?.name
  const rules = org ? rule?.sharing : undefined
  const sharing =
    rules && !rules.locked && isKnown(rules.default) && rules.choices.flatMap((c) => c.access).length > 1
      ? rules
      : undefined
  // No choice, and the new space is open all the same: it is said.
  const fixed = !sharing && rules && rules.default.who !== 'members' ? rules.default : undefined
  const [generalChoice, setGeneralChoice] = useState<GeneralAccess | null>(null)
  const general = generalChoice ?? sharing?.default ?? MEMBERS_ONLY
  // What the modes allow: the server's disk, a remote of their own (a platform, or an address), the organization's target.
  const modes = rule?.modes
  const canServer = answered && (!modes || modes.allowed.includes('server'))
  const canOwn = answered && (!modes || modes.allowed.includes('own'))
  const canTenant = answered && !!modes?.allowed.includes('tenant')
  const tenantMissing = !!modes?.missing.includes('tenant')
  const canSite = answered && !!modes?.allowed.includes('site')
  const siteMissing = !!modes?.missing.includes('site')
  const shownProviders = canOwn ? providers : []
  // The default's place, then the first place left when it is not one.
  const places = [
    ...(canServer ? [''] : []),
    ...shownProviders.map((p) => p.id),
    // A plain address is given after the space exists, so it is no way in where the server is not allowed.
    ...(canOwn && canServer && providers.length > 0 ? [OTHER] : []),
    ...(canTenant && !tenantMissing ? [TENANT] : []),
    ...(canSite && !siteMissing ? [SITE] : []),
  ]
  const defaultWhere = (() => {
    const want =
      modes?.default === 'own'
        ? (shownProviders[0]?.id ?? OTHER)
        : modes?.default === 'tenant'
          ? TENANT
          : modes?.default === 'site'
            ? SITE
            : ''
    return places.includes(want) ? want : (places[0] ?? '')
  })()
  const where = picked !== null && places.includes(picked) ? picked : defaultWhere
  const provider = shownProviders.find((p) => p.id === where) ?? null
  const useRepo = provider !== null
  // The owner's own choice, once they touch the box; until then nothing is sent and the default decides.
  const [assetsChoice, setAssetsChoice] = useState<boolean | null>(null)
  const withAssets = assetsChoice ?? rule?.on ?? false
  // With the bucket on offer the box becomes a choice of three; the same rule, nothing sent until they pick another.
  const [placeChoice, setPlaceChoice] = useState<Place | null>(null)
  const place: Place = placeChoice ?? PLACES.find((x) => x === rule?.effective) ?? 'space'
  const bucketChoice = rule?.canBucket === true
  const [owner, setOwner] = useState('')
  const [repo, setRepo] = useState('')
  const [repoTouched, setRepoTouched] = useState(false)
  const [priv, setPriv] = useState(true)
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  // The refusal says storage is full and the person administers the site: where to look.
  const storagePage = useReachable()(STORAGE_BUDGET_PATH)
  const [storageFull, setStorageFull] = useState(false)
  const [fieldError, setFieldError] = useState<{ name?: string; repo?: string; description?: string }>({})
  // A repository the server made and could not use yet, or one that was there already: the retry connects to it.
  const [left, setLeft] = useState<Left | null>(null)
  const [taken, setTaken] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<'create' | 'existing' | 'left'>('create')
  // A repository name the form suggested is not something typed.
  useTold(entered, name !== '' || description !== '' || (repoTouched && repo !== ''))
  useTold(making, busy)
  const { gone, told } = useToldByToast()
  const input = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useFaultInView(form, fieldError)
  useEffect(() => input.current?.select(), [])

  const owners = useConnectionOwners(where, useRepo)
  const recheck = useRecheckOwners(where)
  const list: ConnectionOwner[] = owners.data?.pages.flatMap((p) => p.items) ?? []
  // The first account until the person picks one.
  const chosen = list.find((o) => o.login === owner) ?? list[0]
  const connected = provider?.connection?.state === 'ok'

  const submit = async (e: FormEvent, existing?: { owner: string; name: string }) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    const problems: typeof fieldError = {}
    if (trimmed === '' || Array.from(trimmed).length > 80) problems.name = t.spaces.nameInvalid
    let gh: NewSync | undefined
    if (useRepo) {
      const repoName = existing?.name ?? repo.trim()
      const ownerLogin = existing?.owner ?? chosen?.login ?? ''
      if (!repoNameOk(repoName)) problems.repo = tg.newSpace.repoInvalid
      if (
        Array.from(description).length > 350 ||
        Array.from(description).some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
      )
        problems.description = tg.newSpace.descriptionInvalid
      if (ownerLogin === '') problems.repo ??= tg.newSpace.ownerNone
      gh = {
        provider: where,
        owner: ownerLogin,
        name: repoName,
        private: priv,
        ...(description.trim() ? { description: description.trim() } : {}),
        create: existing === undefined,
        ...(bucketChoice
          ? placeChoice !== null && placeChoice !== rule?.effective
            ? { assets: placeChoice === 'bucket' ? ('bucket' as const) : placeChoice === 'repository' }
            : {}
          : assetsChoice !== null && assetsChoice !== rule?.on
            ? { assets: assetsChoice }
            : {}),
      }
    }
    setFieldError(problems)
    if (Object.keys(problems).length > 0) return
    setBusy(true)
    setError('')
    setStorageFull(false)
    setLeft(null)
    setTaken(false)
    try {
      const mode =
        where === ''
          ? ('server' as const)
          : where === TENANT
            ? ('tenant' as const)
            : where === SITE
              ? ('site' as const)
              : ('own' as const)
      // A Chinese-language app names the inbox folder in Chinese.
      const space = await create.mutateAsync({
        name: trimmed,
        inbox: t.inbox.folderName,
        ...(gh ? { sync: gh } : {}),
        // As with the rest, said only where it differs from the default.
        ...(sharing && !sameGeneral(general, sharing.default) ? { general } : {}),
        // Said only where the server could not tell from the request: a space with a repository is "own", and the
        // default is what a request that does not say gets.
        ...(modes && !gh && mode !== modes.default ? { mode } : {}),
      })
      // The person has gone to another space meanwhile: they stay there.
      if (gone.current) return void toast.success(t.spaces.made(space.name))
      onCreated(space, where === OTHER ? { openSync: true } : undefined)
      onClose()
    } catch (err) {
      if (told(err, t.spaces.new)) return
      setBusy(false)
      explain(err)
    }
  }

  const explain = (err: unknown) => {
    if (!(err instanceof ApiError)) return setError(t.spaces.failed)
    const body = err.body as { repo?: { fullName?: string; htmlUrl?: string } } | undefined
    const code = err.code as string
    switch (code) {
      case 'content_refused':
        return setFieldError({ name: err.message })
      case 'name_taken':
        setTaken(true)
        return setFieldError({ repo: tg.newSpace.errors.nameTaken })
      case 'push_failed':
      case 'repo_not_in_installation':
      case 'internal':
        if (body?.repo?.fullName) setLeft({ fullName: body.repo.fullName, htmlUrl: body.repo.htmlUrl ?? '' })
        return setError(
          code === 'repo_not_in_installation'
            ? tg.newSpace.errors.notInInstallation
            : code === 'push_failed'
              ? tg.newSpace.errors.pushFailed
              : t.spaces.failed,
        )
      case 'provider_refused':
        return setError(tg.newSpace.errors.noPermission(err.serverMessage ?? err.message))
      case 'app_not_installed':
        return setError(tg.newSpace.errors.notInstalled(chosen?.login ?? ''))
      case 'app_missing_permission':
        if (body?.repo?.fullName) setLeft({ fullName: body.repo.fullName, htmlUrl: body.repo.htmlUrl ?? '' })
        return setError(
          tg.newSpace.errors.missingPermission((err.body as { missing?: string[] } | undefined)?.missing ?? []),
        )
      case 'owner_not_allowed':
        return setError(tg.newSpace.errors.ownerNotAllowed)
      case 'not_connected':
        return setError(tg.newSpace.errors.notAuthorized)
      case 'provider_not_configured':
        return setError(tg.newSpace.errors.notConfigured)
      case 'rate_limited':
        return setError(where === TENANT ? tg.newSpace.errors.capReached : tg.newSpace.errors.rateLimited)
      case 'storage_target_error':
        return setError(tg.newSpace.errors.targetError((err.body as { reason?: string } | undefined)?.reason ?? ''))
      case 'unavailable':
        return setError(tg.newSpace.errors.unavailable)
      case 'temporarily_unavailable':
        setStorageFull(isStorageCause(err))
        return setError(err.message)
      default:
        return setError(err.message || t.spaces.failed)
    }
  }

  const connect = async () => {
    try {
      // Installing the App on one's own account connects it in the same step.
      const { url } = await api.connectionStart(where, window.location.pathname, true)
      window.location.assign(url)
    } catch (err) {
      explain(err)
    }
  }

  const [leftOwner, leftName] = left ? left.fullName.split('/') : ['', '']

  // A repository of one's own comes first, unless the administrators keep everything in one place.
  const ownIsFirst = ownFirst(rule?.level)
  // Where it is the only kind of place there is, it is not a recommendation.
  const ownIsAdvised = ownIsFirst && (canServer || places.includes(TENANT) || places.includes(SITE))
  const ownPlaces = (
    <>
      {shownProviders.map((p) => (
        <label key={p.id} className={`${CHECK_LABEL} cursor-pointer gap-x-2 text-sm`}>
          <Radio
            name="new-space-where"
            className={CHECK_LINE}
            checked={where === p.id}
            onChange={() => setWhere(p.id)}
          />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-1.5 font-medium">
              <BrandIcon type={p.type} className="size-4" />
              {tg.newSpace.whereSync(p.name)}
              {ownIsAdvised && <Badge variant="secondary">{tm.change.recommended}</Badge>}
            </span>
            <span className="block text-xs text-muted-foreground">{tg.newSpace.optionHelp}</span>
          </span>
        </label>
      ))}
      {places.includes(OTHER) && (
        <label className={`${CHECK_LABEL} cursor-pointer gap-x-2 text-sm`}>
          <Radio
            name="new-space-where"
            className={CHECK_LINE}
            checked={where === OTHER}
            onChange={() => setWhere(OTHER)}
          />
          <span className="min-w-0">
            <span className="block font-medium">{tg.newSpace.whereOther}</span>
            <span className="block text-xs text-muted-foreground">{tg.newSpace.whereOtherHelp}</span>
          </span>
        </label>
      )}
      <Reveal open={where === OTHER}>
        {/* Under the words of its option, not under the mark that picks it. */}
        <div className="pl-6.5">
          <AcceptedServices hosts={connections.data?.remoteHosts} providers={providers} />
        </div>
      </Reveal>
      {!canServer && canOwn && (
        <p className="text-xs break-words text-muted-foreground">
          {shownProviders.length > 0 ? tg.newSpace.addressNeedsServer : tg.newSpace.noPlatform}
        </p>
      )}
    </>
  )
  const sharedPlaces = (
    <>
      {places.includes(TENANT) && (
        <label className={`${CHECK_LABEL} cursor-pointer gap-x-2 text-sm`}>
          <Radio
            name="new-space-where"
            className={CHECK_LINE}
            checked={where === TENANT}
            onChange={() => setWhere(TENANT)}
          />
          <span className="min-w-0">
            <span className="block font-medium">{tg.newSpace.whereTenant}</span>
            <span className="block text-xs text-muted-foreground">{tg.newSpace.whereTenantHelp}</span>
          </span>
        </label>
      )}
      {places.includes(SITE) && (
        <label className={`${CHECK_LABEL} cursor-pointer gap-x-2 text-sm`}>
          <Radio
            name="new-space-where"
            className={CHECK_LINE}
            checked={where === SITE}
            onChange={() => setWhere(SITE)}
          />
          <span className="min-w-0">
            <span className="block font-medium">{tg.newSpace.whereSite}</span>
            <span className="block text-xs text-muted-foreground">{tg.newSpace.whereSiteHelp}</span>
          </span>
        </label>
      )}
      {canServer && (
        <label className={`${CHECK_LABEL} cursor-pointer gap-x-2 text-sm`}>
          <Radio name="new-space-where" className={CHECK_LINE} checked={where === ''} onChange={() => setWhere('')} />
          <span className="min-w-0">
            <span className="block font-medium">{tg.newSpace.whereServer}</span>
            <span className="block text-xs text-muted-foreground">{tg.newSpace.whereServerHelp}</span>
          </span>
        </label>
      )}
    </>
  )

  return (
    // Not all of it fits over a keyboard: the fields scroll, and the buttons stay in view.
    <DialogContent scroll className="flex flex-col overflow-hidden">
      <form
        ref={form}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
        onSubmit={(e) => {
          setAsked('create')
          void submit(e)
        }}
        noValidate
      >
        <DialogHeader>
          <DialogTitle>{t.spaces.newTitle}</DialogTitle>
          <DialogDescription>{t.spaces.nameHelp}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field
            label={t.spaces.nameLabel}
            inputRef={input}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (!repoTouched) setRepo(repoNameFrom(e.target.value))
            }}
            error={fieldError.name}
            autoFocus
            autoComplete="off"
          />

          {sharing && (
            <div className="pb-fade grid min-w-0 gap-1.5">
              <span className="text-sm font-medium">{tsh.general}</span>
              <GeneralSelect
                value={general}
                org={org!}
                why={(g) => (allows(sharing.choices, g) ? undefined : tsh.notAllowedByOrganization)}
                hideRefused
                onChange={setGeneralChoice}
              />
            </div>
          )}

          {fixed && (
            <div className="pb-fade grid min-w-0 gap-1.5">
              <span className="text-sm font-medium">{tsh.general}</span>
              <FixedAccess general={fixed} org={org!} />
              <p className="text-xs text-muted-foreground">{tsh.forced}</p>
            </div>
          )}

          {(places.length > 1 || (!canServer && canOwn && places.length > 0)) && (
            <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 pb-fade">
              <legend className="px-1 text-xs text-muted-foreground">{tg.newSpace.legend}</legend>
              {ownIsFirst ? ownPlaces : sharedPlaces}
              {ownIsFirst ? sharedPlaces : ownPlaces}
              <Reveal open={useRepo}>
                <div className="flex min-w-0 flex-col gap-3">
                  {bucketChoice && rule && (
                    <fieldset className="grid min-w-0 gap-1" data-slot="assets-place">
                      <legend className="mb-1 text-sm font-medium">{ts.assets.newSpaceWhere}</legend>
                      {rule.places.map((x) => (
                        <label
                          key={x}
                          className={`${CHECK_LABEL} min-h-11 gap-x-2 text-sm sm:min-h-10 ${rule.locked || rule.places.length < 2 ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
                        >
                          <Radio
                            name="new-space-assets"
                            className={CHECK_LINE}
                            checked={place === x}
                            disabled={rule.locked || rule.places.length < 2}
                            onChange={() => setPlaceChoice(x)}
                          />
                          <span className="min-w-0">
                            <span className="block font-medium">
                              {x === 'space'
                                ? ts.assets.newSpaceSpace
                                : x === 'repository'
                                  ? ts.assets.newSpace
                                  : ts.assets.newSpaceBucket}
                            </span>
                            {x === 'bucket' && (
                              <span className="block text-xs text-muted-foreground">
                                {ts.assets.newSpaceBucketHelp}
                              </span>
                            )}
                            {x === 'repository' && (
                              <span className="block text-xs text-muted-foreground">{ts.assets.newSpaceHelp}</span>
                            )}
                          </span>
                        </label>
                      ))}
                      {(rule.locked || rule.places.length < 2) && (
                        <span className="text-xs text-muted-foreground">{ts.assets.locked}</span>
                      )}
                    </fieldset>
                  )}
                  {!bucketChoice && rule?.canRepo && (
                    <label
                      className={`${CHECK_LABEL} min-h-10 gap-x-2 text-sm ${rule.locked ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
                    >
                      <Checkbox
                        className={CHECK_LINE}
                        checked={withAssets}
                        disabled={rule.locked}
                        onChange={(e) => setAssetsChoice(e.target.checked)}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{ts.assets.newSpace}</span>
                        <span className="block text-xs text-muted-foreground">
                          {rule.locked ? ts.assets.locked : ts.assets.newSpaceHelp}
                        </span>
                      </span>
                    </label>
                  )}
                  <Arrive
                    waiting={
                      owners.isPending && (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Spinner />
                          {tg.newSpace.loadingOwners}
                        </p>
                      )
                    }
                  >
                    {owners.isError ? (
                      <p role="alert" className="text-sm text-destructive break-words">
                        {t.fmt.labeled(tg.newSpace.ownersFailed, owners.error.message)}
                      </p>
                    ) : list.length === 0 ? (
                      <div className="grid grid-cols-1 gap-2 text-sm">
                        <p className="text-muted-foreground">{tg.newSpace.ownerNone}</p>
                        {provider?.userAuthorization && !connected && (
                          <div>
                            <Button type="button" variant="outline" onClick={() => void connect()}>
                              {tg.newSpace.connect}
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="grid min-w-0 grid-cols-1 gap-1.5">
                        <Label htmlFor="new-space-owner">{tg.newSpace.owner}</Label>
                        <NativeSelect
                          id="new-space-owner"
                          value={chosen?.login ?? ''}
                          onChange={(e) => setOwner(e.target.value)}
                        >
                          {list.map((o) => (
                            <option key={o.login} value={o.login}>
                              {o.login}
                              {o.type === 'Organization' ? ` · ${tg.newSpace.organization}` : ''}
                              {o.needsInstall ? ` · ${tg.newSpace.needsInstall}` : ''}
                            </option>
                          ))}
                        </NativeSelect>
                        {owners.hasNextPage && (
                          <div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              busy={owners.isFetchingNextPage && tg.newSpace.moreOwners}
                              onClick={() => void owners.fetchNextPage()}
                            >
                              {tg.newSpace.moreOwners}
                            </Button>
                          </div>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {chosen?.via === 'app' ? tg.newSpace.viaApp : tg.newSpace.viaUser(provider?.name ?? '')}
                        </p>
                        <Reveal open={!!chosen?.needsInstall}>
                          {chosen?.needsInstall && (
                            <div className="grid grid-cols-1 gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm">
                              <p className="break-words">{tg.newSpace.needsInstallHelp(chosen.login)}</p>
                              <div>
                                <Button type="button" variant="outline" size="sm" onClick={() => void connect()}>
                                  {tg.newSpace.installOnMine}
                                </Button>{' '}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  busy={recheck.isPending && tg.newSpace.checkingAgain}
                                  onClick={() => recheck.mutate()}
                                >
                                  {tg.newSpace.checkAgain}
                                </Button>
                                {recheck.isError && (
                                  <span role="alert" className="ml-2 text-xs text-destructive">
                                    {tg.newSpace.checkFailed}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                        </Reveal>
                      </div>
                    )}
                  </Arrive>

                  <Field
                    label={tg.newSpace.repoName(provider?.name ?? '')}
                    help={tg.newSpace.repoNameHelp}
                    value={repo}
                    onChange={(e) => {
                      setRepo(e.target.value)
                      setRepoTouched(true)
                      setTaken(false)
                    }}
                    error={fieldError.repo}
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full min-w-0"
                  />
                  <label className={`${CHECK_LABEL} cursor-pointer gap-x-2 text-sm`}>
                    <Checkbox className={CHECK_LINE} checked={priv} onChange={(e) => setPriv(e.target.checked)} />
                    <span className="min-w-0">
                      <span className="block font-medium">{tg.newSpace.private}</span>
                      <span className="block text-xs text-muted-foreground">
                        {tg.newSpace.privateHelp(provider?.name ?? '')}
                      </span>
                    </span>
                  </label>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Label htmlFor="new-space-description">{tg.newSpace.description}</Label>
                    <Textarea
                      id="new-space-description"
                      rows={2}
                      maxLength={350}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="w-full min-w-0"
                      aria-invalid={fieldError.description ? true : undefined}
                    />
                    <Reveal open={!!fieldError.description}>
                      <p className="text-xs text-destructive">{fieldError.description}</p>
                    </Reveal>
                  </div>
                  <Reveal open={taken && !!chosen}>
                    {taken && chosen && (
                      <div className="grid grid-cols-1 gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                        <p className="break-words">{tg.newSpace.takenAsk(`${chosen.login}/${repo.trim()}`)}</p>
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            busy={busy && asked === 'existing' && tg.newSpace.useExisting}
                            disabled={busy}
                            onClick={(e) => {
                              setAsked('existing')
                              void submit(e, { owner: chosen.login, name: repo.trim() })
                            }}
                          >
                            {tg.newSpace.useExisting}
                          </Button>
                        </div>
                      </div>
                    )}
                  </Reveal>
                </div>
              </Reveal>
            </fieldset>
          )}

          <Reveal open={answered && places.length === 0}>
            <p role="alert" className="rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-sm break-words">
              {tenantMissing
                ? tg.newSpace.whereTenantMissing
                : siteMissing
                  ? tg.newSpace.whereSiteMissing
                  : tg.newSpace.noPlace}
            </p>
          </Reveal>
          <Reveal open={!!left}>
            {left && (
              <div
                role="alert"
                className="grid grid-cols-1 gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm"
              >
                <p className="break-words">{tg.newSpace.leftBehind(left.fullName)}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    busy={busy && asked === 'left' && tg.newSpace.useLeft}
                    disabled={busy}
                    onClick={(e) => {
                      setAsked('left')
                      void submit(e, { owner: leftOwner, name: leftName })
                    }}
                  >
                    {tg.newSpace.useLeft}
                  </Button>
                  {left.htmlUrl && /^https?:\/\//.test(left.htmlUrl) && (
                    <a
                      className="inline-flex items-center gap-1 text-xs break-all underline underline-offset-4"
                      href={left.htmlUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {tg.newSpace.openOnGitHub}
                      <ExternalLink className="size-3 shrink-0" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </Reveal>
        </DialogBody>
        {/* Not among the fields, where it could be out of view under the button that was pressed. */}
        <Reveal open={!!error}>
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm break-words text-destructive"
          >
            {error}
          </p>
          {storageFull && storagePage && (
            <Link
              to={storagePage}
              onClick={onClose}
              className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {tp.refused.storageLink}
            </Link>
          )}
        </Reveal>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {t.spaces.cancel}
          </Button>
          <Button
            type="submit"
            busy={busy && asked === 'create' && (useRepo ? tg.newSpace.creating : t.spaces.create)}
            disabled={busy || (answered && places.length === 0)}
          >
            {t.spaces.create}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
