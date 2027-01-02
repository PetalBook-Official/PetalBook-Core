import { can } from '@/lib/access'
import { settingPath } from './settings/places'
import { CardRowsSkeleton, PanelSkeleton } from '@/components/skeletons'
import { CopyButton } from '@/components/ui/copy-button'
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileKey,
  FlaskConical,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTold } from '@/lib/kept'
import { useServerOrigin } from '@/lib/publicAddress'
import { toast } from 'sonner'
import type { UseQueryResult } from '@tanstack/react-query'
import type { ProviderAddresses } from '@/api/types'
import { adminApi, useAuthProviders, useProviderTemplates, useSyncedGroups, useTenantProviders } from '@/api/admin'
import { ApiError } from '@/api/client'
import { Link, useSearchParams } from 'react-router'
import { keys, useSession } from '@/api/hooks'
import type {
  AuthProvider,
  ProviderClass,
  ProviderInput,
  ProviderKind,
  OAuth2AuthMethod,
  ProviderTemplate,
  ProviderTestResult,
} from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { ssoErrorMessage } from '@/pages/auth/LoginPage'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { ErrorState } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { SwitchField } from '@/components/ui/switch-field'
import { Textarea } from '@/components/ui/textarea'
import { absoluteTime } from '@/lib/time'
import { adminPath } from '@/lib/urls'
import { useDebounced } from '@/lib/useDebounced'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { tg } from '@/i18n/groups'
import { onButton } from '@/i18n/menuWords'
import { RequiredMark } from '@/components/ui/field-mark'
import { Reveal, Rows } from '@/components/ui/motion'
import { RowActionsMenu } from './RowActionsMenu'
import { CARD_EDGE } from '@/lib/density'
import { ROW_SECOND } from '@/lib/listRow'
import { useIsMobile } from '@/hooks/use-mobile'

const tp = tsec.providers
const KINDS: readonly ProviderKind[] = ['oidc', 'saml', 'github', 'oauth2']
// An organization's own single sign-on is OpenID Connect or SAML (3.6 d3); a plain OAuth 2.0 provider is the site's social sign-in.
const ORG_KINDS: readonly ProviderKind[] = ['oidc', 'saml']

// Where the section's providers live: the site's (/api/admin/providers), or one tenant's own
// (/api/admin/tenants/{tenant}/providers, 3.6 d3). Every part of the section calls through this.
interface ProviderApi {
  tenant: string | null
  create: (input: ProviderInput) => Promise<AuthProvider>
  patch: (id: string, input: ProviderInput) => Promise<AuthProvider>
  remove: (id: string, force: boolean) => Promise<void>
  check: (id: string) => Promise<AuthProvider>
  rotate: (id: string) => Promise<AuthProvider>
  finishRotation: (id: string, force: boolean) => Promise<AuthProvider>
  cancelRotation: (id: string) => Promise<AuthProvider>
  test: (id: string) => Promise<{ url: string }>
  testResult: (id: string) => Promise<{ result: ProviderTestResult | null }>
}

const siteApi: ProviderApi = {
  tenant: null,
  create: (input) => adminApi.createAuthProvider(input),
  patch: (id, input) => adminApi.patchAuthProvider(id, input),
  remove: (id, force) => adminApi.deleteAuthProvider(id, force),
  check: (id) => adminApi.checkAuthProvider(id),
  rotate: (id) => adminApi.rotateSamlKey(id),
  finishRotation: (id, force) => adminApi.finishSamlRotation(id, force),
  cancelRotation: (id) => adminApi.cancelSamlRotation(id),
  test: (id) => adminApi.testAuthProvider(id),
  testResult: (id) => adminApi.authProviderTestResult(id),
}

function tenantApi(tenant: string): ProviderApi {
  return {
    tenant,
    create: (input) => adminApi.createTenantProvider(tenant, input),
    patch: (id, input) => adminApi.patchTenantProvider(tenant, id, input),
    remove: (id, force) => adminApi.deleteTenantProvider(tenant, id, force),
    check: (id) => adminApi.checkTenantProvider(tenant, id),
    rotate: (id) => adminApi.rotateTenantSamlKey(tenant, id),
    finishRotation: (id, force) => adminApi.finishTenantSamlRotation(tenant, id, force),
    cancelRotation: (id) => adminApi.cancelTenantSamlRotation(tenant, id),
    // The test comes back to the page it was started on, in the same scope.
    test: (id) => adminApi.testTenantProvider(tenant, id, window.location.pathname),
    testResult: (id) => adminApi.tenantProviderTestResult(tenant, id),
  }
}

const ProviderScope = createContext<ProviderApi>(siteApi)
const useProviderApi = () => useContext(ProviderScope)
// Whether the tenant whose providers these are has features.idpAdmins: only then its provider names administrators.
const IdpAdmins = createContext(false)
// What the callbacks of a new provider are built on, from the server's list (the server's address while it says none).
const Addresses = createContext<ProviderAddresses | null>(null)
const useAddresses = (): ProviderAddresses => {
  const a = useContext(Addresses)
  const own = useServerOrigin() ?? ''
  return { site: a?.site || own, host: a?.host || own }
}

// What a refusal of the provider endpoints says, in words.
function refusal(e: unknown): string {
  if (!(e instanceof ApiError)) return tp.errors.unknown
  if (e.code === 'group_not_synced') return tg.provider.errors.notSynced
  if (e.code === 'group_not_found') return tg.provider.errors.notFound
  if (e.code === 'exists' && /mapped twice/.test(e.message)) return tg.provider.errors.exists
  if (e.code !== 'invalid' && Object.hasOwn(tp.errors, e.code)) return tp.errors[e.code]
  return e.message || tp.errors.unknown
}

// The site's sign-in providers; with `tenant`, that tenant's own single sign-on (OpenID Connect and SAML only, no
// templates). `off`: the tenant's features.ownSso is off (its providers are kept and shown, none can be added).
export function ProvidersSection({
  tenant,
  off = false,
  idpAdmins = false,
  children,
}: {
  tenant?: string
  off?: boolean
  idpAdmins?: boolean
  children?: ReactNode
}) {
  return tenant ? (
    <TenantProviders tenant={tenant} off={off} idpAdmins={idpAdmins}>
      {children}
    </TenantProviders>
  ) : (
    <SiteProviders />
  )
}

function SiteProviders() {
  const providers = useAuthProviders()
  return (
    <ProviderScope.Provider value={siteApi}>
      <ProvidersBody providers={providers} title={tp.title} help={tp.help} id="security-providers" />
    </ProviderScope.Provider>
  )
}

function TenantProviders({
  tenant,
  off,
  idpAdmins,
  children,
}: {
  tenant: string
  off: boolean
  idpAdmins: boolean
  children?: ReactNode
}) {
  const providers = useTenantProviders(tenant, !off)
  const [api] = useState(() => tenantApi(tenant))
  return (
    <ProviderScope.Provider value={api}>
      <IdpAdmins.Provider value={idpAdmins}>
        <ProvidersBody providers={providers} title={tp.org.title} help={tp.org.help} id="org-providers" off={off}>
          {children}
        </ProvidersBody>
      </IdpAdmins.Provider>
    </ProviderScope.Provider>
  )
}

function ProvidersBody({
  providers,
  title,
  help,
  id,
  off = false,
  children,
}: {
  providers: UseQueryResult<{ providers: AuthProvider[]; addresses?: ProviderAddresses }, Error>
  title: string
  help: string
  id: string
  off?: boolean
  children?: ReactNode
}) {
  const [editing, setEditing] = useState<AuthProvider | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AuthProvider | null>(null)
  const list = providers.data?.providers ?? []
  // Set by the form in the dialog: something was entered and not saved, or it is being saved.
  const dirtyRef = useRef(false)
  const busyRef = useRef(false)
  const { ask, question } = useQuestion(editing !== null)
  const mayDiscard = async () => !busyRef.current && (!dirtyRef.current || (await ask(tp.discardEdits)))
  const close = async () => {
    if (await mayDiscard()) setEditing(null)
  }
  if (off)
    return (
      <SettingsSection title={title} description={help} id={id}>
        <p className="text-sm text-muted-foreground" data-slot="feature-off">
          {tp.org.featureOff}
        </p>
      </SettingsSection>
    )
  return (
    <Addresses.Provider value={providers.data?.addresses ?? null}>
      <SettingsSection title={title} description={help} id={id}>
        {children}
        <div>
          <Button type="button" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" />
            {tp.add}
          </Button>
        </div>
        {providers.isPending ? (
          <CardRowsSkeleton />
        ) : providers.isError ? (
          <ErrorState
            error={providers.error}
            message={t.fmt.labeled(tp.loadFailed, providers.error.message)}
            onRetry={() => void providers.refetch()}
          />
        ) : (
          <>
            {list.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{tp.empty}</p>}
            <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden" data-slot="providers">
              {list.map((p) => (
                <ProviderRow key={p.id} p={p} onEdit={() => setEditing(p)} onDelete={() => setDeleting(p)} />
              ))}
            </Rows>
          </>
        )}
        <Dialog open={editing !== null} asks onOpenChange={(open) => !open && void close()}>
          {question}
          <DialogContent sheet className="max-w-2xl gap-4 sm:max-w-2xl">
            {editing === 'new' ? (
              <NewProvider
                onDone={() => setEditing(null)}
                onCancel={() => void close()}
                mayDiscard={mayDiscard}
                dirtyRef={dirtyRef}
                busyRef={busyRef}
              />
            ) : (
              <>
                <DialogHeader>
                  <DialogTitle>{editing === null ? tp.createTitle : tp.editTitle(editing.name)}</DialogTitle>
                  <DialogDescription className="sr-only">{tp.help}</DialogDescription>
                </DialogHeader>
                {editing !== null && (
                  <>
                    <ProviderFacts p={editing} />
                    <ProviderForm
                      key={editing.id}
                      initial={editing}
                      onDone={() => setEditing(null)}
                      onCancel={() => void close()}
                      dirtyRef={dirtyRef}
                      busyRef={busyRef}
                    />
                  </>
                )}
              </>
            )}
          </DialogContent>
        </Dialog>
        <DeleteDialog provider={deleting} onClose={() => setDeleting(null)} />
        <TestOutcome />
      </SettingsSection>
    </Addresses.Provider>
  )
}

// Where a test sign-in comes back to: `?provider_test=<id>` (the result is read once) or `?sso_error=<code>`. Both are
// shown, then taken out of the address.
function TestOutcome() {
  const api = useProviderApi()
  const [params, setParams] = useSearchParams()
  const [arrival] = useState(() => ({ id: params.get('provider_test'), error: params.get('sso_error') }))
  const [result, setResult] = useState<ProviderTestResult | null>(null)
  const [message, setMessage] = useState(arrival.error ? ssoErrorMessage(arrival.error) : '')
  const [open, setOpen] = useState(arrival.id !== null || arrival.error !== null)
  const read = useRef(false)
  useEffect(() => {
    if (params.has('provider_test') || params.has('sso_error'))
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('provider_test')
          next.delete('sso_error')
          return next
        },
        { replace: true },
      )
    if (arrival.id === null || arrival.error !== null) return
    // Read once: the server forgets the result, so a second read (a remount) would find nothing.
    if (read.current) return
    read.current = true
    api
      .testResult(arrival.id)
      .then((r) => (r.result ? setResult(r.result) : setMessage(tp.testNone)))
      .catch((e) => setMessage(`${tp.testFailed}: ${refusal(e)}`))
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const rows: [string, ReactNode][] = result
    ? [
        [tp.testSubject, result.subject],
        [
          tp.testEmail,
          result.email ? `${result.email} (${result.emailTrusted ? tp.testVerified : tp.testUnverified})` : '—',
        ],
        [tp.testName, result.name || '—'],
        ...(result.unresolved.length > 0
          ? ([[tp.testUnresolved, result.unresolved.join(', ')]] as [string, ReactNode][])
          : []),
        ...((result.groups ?? []).length > 0
          ? ([
              [
                tp.testGroups,
                <ul key="groups" className="grid gap-1" data-slot="test-groups">
                  {(result.groups ?? []).map((g) => (
                    <li key={g.value} className="min-w-0">
                      <code className="font-mono text-xs break-all select-all">{g.value}</code>
                      {g.label !== '' && <span className="text-muted-foreground"> {g.label}</span>}
                    </li>
                  ))}
                </ul>,
              ],
            ] as [string, ReactNode][])
          : []),
      ]
    : []
  return (
    <Dialog open={open && (result !== null || message !== '')} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tp.testTitle}</DialogTitle>
          <DialogDescription>{result ? tp.testHelp : message}</DialogDescription>
        </DialogHeader>
        {result && (
          // Names beside values from the width the dialog has on any screen but a phone's (it is 32rem at most).
          <dl
            className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 text-sm @md:grid-cols-[auto_1fr]"
            data-slot="test-result"
          >
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-all">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            {tp.testClose}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// What changing a provider changes elsewhere: the settings page (is there a provider at all) and what the sign-in page draws.
function useChanged() {
  const qc = useQueryClient()
  const { tenant } = useProviderApi()
  return () => {
    if (tenant) {
      void qc.invalidateQueries({ queryKey: keys.tenantProviders(tenant) })
      void qc.invalidateQueries({ queryKey: keys.tenantDomains(tenant) })
    }
    void qc.invalidateQueries({ queryKey: keys.adminProviders })
    void qc.invalidateQueries({ queryKey: keys.adminSecurity })
    void qc.invalidateQueries({ queryKey: ['admin', 'audit'] })
    void qc.invalidateQueries({ queryKey: keys.providers })
  }
}

// What is known of a provider that its form has no field for: at the head of its edit dialog.
function ProviderFacts({ p }: { p: AuthProvider }) {
  const facts: [string, string][] = [
    ...(p.status.checked ? [[tp.lastChecked, absoluteTime(p.status.checked)] as [string, string]] : []),
    ...(p.domains?.length ? [[tp.org.domainsLabel, p.domains.join(', ')] as [string, string]] : []),
  ]
  if (facts.length === 0) return null
  return (
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs/5" data-slot="provider-facts">
      {facts.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function ProviderRow({ p, onEdit, onDelete }: { p: AuthProvider; onEdit: () => void; onDelete: () => void }) {
  const api = useProviderApi()
  const changed = useChanged()
  const narrow = useIsMobile()
  // What is running: only the button that asked for it shows it, and all the others wait.
  const [running, setRunning] = useState<'' | 'check' | 'test' | 'enable'>('')
  const busy = running !== ''
  const [error, setError] = useState('')
  const run = async (what: 'check' | 'test' | 'enable', fn: () => Promise<unknown>, done?: string) => {
    setRunning(what)
    setError('')
    try {
      await fn()
      changed()
      if (done) toast.success(done)
    } catch (e) {
      setError(refusal(e))
    }
    setRunning('')
  }
  const check = () => void run('check', () => api.check(p.id), tp.refreshed)
  const test = () =>
    void run('test', async () => {
      const { url } = await api.test(p.id)
      window.location.assign(url)
    })
  const enable = (
    <Switch
      checked={p.enabled}
      disabled={busy}
      aria-label={t.fmt.labeled(p.enabled ? tp.enabled : tp.disabled, p.name)}
      onCheckedChange={(on) => void run('enable', () => api.patch(p.id, { enabled: on }))}
    />
  )
  const fault = !p.status.ok && p.status.message
  // A narrow screen: the name with its switch and its menu, one line of what it is and how it does, and a third only for a
  // fault. The slug and the class are in the form of the edit dialog, the last check and the domains at its head.
  if (narrow)
    return (
      <li className={`min-w-0 ${CARD_EDGE}`} data-provider={p.slug}>
        {/* One line of 24 px. In large text the name asks for a width of its own (none at 16 px), and the switch and the menu
            go onto the next line. */}
        <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <ProviderIcon icon={p.icon} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 basis-[max(0px,7rem-112px)] truncate text-sm font-medium pointer-coarse:text-[0.9375rem]/5">
            {p.name}
          </span>
          <div className="ml-auto flex items-center gap-3">
            {enable}
            {/* What the buttons of a wide row do. */}
            <div className="-my-1.5 -mr-2" data-slot="provider-menu">
              <RowActionsMenu
                label={t.fmt.labeled(tc.lists.more, p.name)}
                actions={[
                  { label: tp.edit, icon: <Pencil />, disabled: busy, onSelect: onEdit },
                  { label: tp.refresh, icon: <RefreshCw />, disabled: busy, onSelect: check },
                  { label: tp.test, icon: <FlaskConical />, disabled: busy, onSelect: test },
                  {
                    label: tp.delete,
                    icon: <Trash2 />,
                    danger: true,
                    separated: true,
                    disabled: busy,
                    onSelect: onDelete,
                  },
                ]}
              />
            </div>
          </div>
        </div>
        <div className={`${ROW_SECOND} pl-8`} data-slot="provider-line">
          {tp.kinds[p.kind]} ·{' '}
          <span className={p.status.ok ? '' : 'text-destructive'}>{p.status.ok ? tp.statusOk : tp.statusBad}</span> ·{' '}
          {tp.people(p.people)}
        </div>
        {fault && (
          <div className="mt-0.5 line-clamp-2 pl-8 text-xs/4 break-words text-destructive" data-slot="provider-fault">
            {fault}
          </div>
        )}
        <FormNotice>{error}</FormNotice>
      </li>
    )
  return (
    <li className="grid min-w-0 grid-cols-1 gap-2 px-3 py-3" data-provider={p.slug}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <ProviderIcon icon={p.icon} className="size-5 shrink-0" />
        <div className="min-w-0 flex-1 basis-48">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 truncate text-sm font-medium">{p.name}</span>
            <Badge variant="secondary">{tp.kinds[p.kind]}</Badge>
            {p.class && <Badge variant="outline">{tp.classes[p.class]}</Badge>}
            {p.status.ok ? (
              <Badge variant="secondary">{tp.statusOk}</Badge>
            ) : (
              <Badge variant="destructive">{tp.statusBad}</Badge>
            )}
            <span className="text-xs text-muted-foreground">{tp.people(p.people)}</span>
          </div>
          <div className="text-xs break-all text-muted-foreground">
            {p.slug}
            {p.status.checked ? ` · ${tp.checked(absoluteTime(p.status.checked))}` : ''}
          </div>
          {fault && <div className="text-xs break-words text-destructive">{fault}</div>}
          {(p.domains?.length ?? 0) > 0 && (
            <div className="text-xs break-all text-muted-foreground" data-slot="routed-domains">
              {tp.org.domains(p.domains.join(', '))}
            </div>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          {enable}
          <span className="text-xs text-muted-foreground">{p.enabled ? tp.enabled : tp.disabled}</span>
        </label>
      </div>
      <div className="flex flex-wrap gap-2" data-slot="provider-actions">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={tp.editFor(p.name)}
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
          {onButton(tp.edit)}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={running === 'check' && tp.refreshing}
          disabled={busy}
          aria-label={tp.refreshFor(p.name)}
          onClick={check}
        >
          <RefreshCw aria-hidden="true" />
          {tp.refresh}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={running === 'test' && tp.test}
          disabled={busy}
          aria-label={tp.testFor(p.name)}
          onClick={test}
        >
          <FlaskConical aria-hidden="true" />
          {tp.test}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={tp.deleteFor(p.name)}
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
          {onButton(tp.delete)}
        </Button>
      </div>
      <FormNotice>{error}</FormNotice>
    </li>
  )
}

function DeleteDialog({ provider, onClose }: { provider: AuthProvider | null; onClose: () => void }) {
  const api = useProviderApi()
  const changed = useChanged()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Set when the server said some accounts have no other way in: the same dialog then asks about forcing.
  const [stranded, setStranded] = useState<number | null>(null)
  const close = () => {
    setStranded(null)
    setError('')
    onClose()
  }
  const remove = async (force: boolean) => {
    if (!provider) return
    setBusy(true)
    setError('')
    try {
      await api.remove(provider.id, force)
      changed()
      toast.success(tp.deleted)
      close()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'provider_in_use') {
        const n = (e.body as { accounts?: number } | undefined)?.accounts
        setStranded(typeof n === 'number' ? n : 1)
      } else setError(refusal(e))
    }
    setBusy(false)
  }
  return (
    <AlertDialog open={provider !== null} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {provider ? (stranded === null ? tp.deleteTitle(provider.name) : tp.deleteInUseTitle(provider.name)) : ''}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {stranded === null ? tp.deleteHelp : tp.deleteInUse(stranded)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FormNotice>{error}</FormNotice>
        <AlertDialogFooter>
          <AlertDialogCancel>{tp.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            busy={busy && (stranded === null ? tp.deleteConfirm : tp.deleteForce)}
            onClick={() => void remove(stranded !== null)}
          >
            {stranded === null ? tp.deleteConfirm : tp.deleteForce}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// --- the form ---------------------------------------------------------------------------

interface F {
  slug: string
  kind: ProviderKind
  class: ProviderClass
  // Sign in with Apple's: the key is write-only (null keeps the stored one).
  apple: { teamId: string; keyId: string; privateKey: string | null }
  name: string
  icon: string
  enabled: boolean
  order: string
  mergeVerifiedEmail: boolean
  oidc: { issuer: string; clientId: string; secret: string | null; scopes: string }
  saml: {
    metadataUrl: string
    metadataXml: string
    entityId: string
    email: string
    name: string
    nameIdFormat: string
    signRequests: boolean
    allowIdpInitiated: boolean
    singleLogout: boolean
  }
  github: { baseUrl: string; clientId: string; secret: string | null }
  oauth2: {
    authorizationEndpoint: string
    tokenEndpoint: string
    userinfoEndpoint: string
    scopes: string
    authMethod: OAuth2AuthMethod
    subject: string
    email: string
    emailVerified: string
    name: string
    clientId: string
    secret: string | null
  }
  groups: {
    enabled: boolean
    claim: string
    missing: 'keep' | 'clear'
    map: { value: string; groupId: string }[]
    // The allowlist, one value per line.
    allow: string
    // The groups that make administrators, one value per line.
    adminGroups: string
    // What to show beside a value (a GitHub organization's login, a team's name), by value.
    labels: Record<string, string>
    // Entra ID: read the groups of an overage from Microsoft Graph.
    overage: boolean
  }
}

const blank = (): F => ({
  slug: '',
  kind: 'oidc',
  class: 'sso',
  apple: { teamId: '', keyId: '', privateKey: null },
  name: '',
  icon: '',
  enabled: true,
  order: '0',
  mergeVerifiedEmail: false,
  oidc: { issuer: '', clientId: '', secret: null, scopes: 'profile email' },
  saml: {
    metadataUrl: '',
    metadataXml: '',
    entityId: '',
    email: 'mail',
    name: 'displayName',
    nameIdFormat: '',
    signRequests: false,
    allowIdpInitiated: false,
    singleLogout: true,
  },
  github: { baseUrl: 'https://github.com', clientId: '', secret: null },
  oauth2: {
    authorizationEndpoint: '',
    tokenEndpoint: '',
    userinfoEndpoint: '',
    scopes: '',
    authMethod: 'client_secret_basic',
    subject: 'id',
    email: 'email',
    emailVerified: '',
    name: '',
    clientId: '',
    secret: null,
  },
  groups: {
    enabled: false,
    claim: 'groups',
    missing: 'keep',
    map: [],
    allow: '',
    adminGroups: '',
    labels: {},
    overage: false,
  },
})

function formOf(p: AuthProvider): F {
  const f = blank()
  f.slug = p.slug
  f.kind = p.kind
  f.class = p.class
  if (p.apple) f.apple = { teamId: p.apple.teamId, keyId: p.apple.keyId, privateKey: null }
  f.name = p.name
  f.icon = p.icon
  f.enabled = p.enabled
  f.order = String(p.order)
  f.mergeVerifiedEmail = p.mergeVerifiedEmail
  if (p.oidc)
    f.oidc = {
      issuer: p.oidc.issuer,
      clientId: p.oidc.clientId,
      secret: null,
      scopes: p.oidc.scopes.join(' '),
    }
  if (p.saml)
    f.saml = {
      metadataUrl: p.saml.metadataUrl,
      metadataXml: p.saml.metadataXml,
      entityId: p.saml.entityId,
      email: p.saml.attributes.email,
      name: p.saml.attributes.name,
      nameIdFormat: p.saml.nameIdFormat,
      signRequests: p.saml.signRequests,
      allowIdpInitiated: p.saml.allowIdpInitiated,
      singleLogout: p.saml.singleLogout,
    }
  f.groups = {
    enabled: p.groups.enabled,
    claim: p.groups.claim,
    missing: p.groups.missing,
    map: p.groups.map.map((e) => ({ ...e })),
    allow: (p.groups.allow ?? []).join('\n'),
    adminGroups: (p.groups.adminGroups ?? []).join('\n'),
    labels: { ...(p.groups.labels ?? {}) },
    overage: p.groups.overage === 'graph',
  }
  if (p.github)
    f.github = {
      baseUrl: p.github.baseUrl,
      clientId: p.github.clientId,
      secret: null,
    }
  if (p.oauth2)
    f.oauth2 = {
      authorizationEndpoint: p.oauth2.authorizationEndpoint,
      tokenEndpoint: p.oauth2.tokenEndpoint,
      userinfoEndpoint: p.oauth2.userinfoEndpoint,
      scopes: p.oauth2.scopes.join(' '),
      authMethod: p.oauth2.authMethod,
      ...p.oauth2.fields,
      clientId: p.oauth2.clientId,
      secret: null,
    }
  return f
}

const words = (s: string) => s.split(/\s+/).filter(Boolean)
const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

// What to send: the whole provider for a new one; for an existing one only what changed.
function inputOf(f: F, was: AuthProvider | null): ProviderInput {
  const base = was ? formOf(was) : null
  // The class is chosen once, when the provider is made; GitHub is always social sign-in.
  const out: ProviderInput = was
    ? {}
    : { slug: f.slug.trim(), kind: f.kind, class: f.kind === 'github' || f.kind === 'oauth2' ? 'social' : f.class }
  const diff = <K extends keyof F>(k: K) => !base || JSON.stringify(f[k]) !== JSON.stringify(base[k])
  if (diff('name')) out.name = f.name.trim()
  if (diff('icon')) out.icon = f.icon
  // A new provider that is left on is not asked to be: the server then keeps one it cannot reach switched off.
  if (was ? diff('enabled') : !f.enabled) out.enabled = f.enabled
  if (diff('order')) out.order = Number(f.order)
  if (diff('mergeVerifiedEmail')) out.mergeVerifiedEmail = f.mergeVerifiedEmail
  const gb = base?.groups
  const groups: NonNullable<ProviderInput['groups']> = {}
  if (f.groups.enabled !== (gb?.enabled ?? false)) groups.enabled = f.groups.enabled
  if (
    f.kind !== 'github' &&
    f.kind !== 'oauth2' &&
    f.groups.claim.trim() !== (gb?.claim ?? (f.kind === 'oidc' ? 'groups' : ''))
  )
    groups.claim = f.groups.claim.trim()
  if (f.groups.missing !== (gb?.missing ?? 'keep')) groups.missing = f.groups.missing
  if (f.kind === 'oidc' && f.groups.overage !== (gb?.overage ?? false)) groups.overage = f.groups.overage ? 'graph' : ''
  const rows = f.groups.map.filter((e) => e.value !== '' || e.groupId !== '')
  if (JSON.stringify(rows) !== JSON.stringify(gb?.map ?? [])) groups.map = rows
  if (f.groups.allow.trim() !== (gb?.allow ?? '').trim()) groups.allow = lines(f.groups.allow)
  if (f.groups.adminGroups.trim() !== (gb?.adminGroups ?? '').trim()) groups.adminGroups = lines(f.groups.adminGroups)
  // A name stays only beside a value that is in use; the server drops the others too.
  const used = new Set([...rows.map((e) => e.value), ...lines(f.groups.allow), ...lines(f.groups.adminGroups)])
  const labels = Object.fromEntries(
    Object.entries(f.groups.labels)
      .filter(([v, l]) => used.has(v) && l.trim() !== '')
      .map(([v, l]) => [v, l.trim()]),
  )
  const labelsWas = Object.fromEntries(Object.entries(gb?.labels ?? {}).filter(([v]) => used.has(v)))
  if (f.kind === 'github' && JSON.stringify(labels) !== JSON.stringify(labelsWas)) groups.labels = labels
  if (Object.keys(groups).length > 0 && f.kind !== 'oauth2') out.groups = groups
  if (f.kind === 'oidc') {
    const o = f.oidc
    const b = base?.oidc
    const block: NonNullable<ProviderInput['oidc']> = {}
    if (!b || o.issuer !== b.issuer) block.issuer = o.issuer.trim()
    if (!b || o.clientId !== b.clientId) block.clientId = o.clientId.trim()
    if (o.secret !== null) block.clientSecret = o.secret
    if (!b || o.scopes !== b.scopes) block.scopes = words(o.scopes)
    if (Object.keys(block).length || !was) out.oidc = block
    if (was?.template === 'apple') {
      const a = f.apple
      const ab = base?.apple
      const apple: NonNullable<ProviderInput['apple']> = {}
      if (a.teamId !== ab?.teamId) apple.teamId = a.teamId.trim()
      if (a.keyId !== ab?.keyId) apple.keyId = a.keyId.trim()
      if (a.privateKey !== null) apple.privateKey = a.privateKey
      if (Object.keys(apple).length) out.apple = apple
    }
  } else if (f.kind === 'saml') {
    const s = f.saml
    const b = base?.saml
    const block: NonNullable<ProviderInput['saml']> = {}
    if (!b || s.metadataUrl !== b.metadataUrl) block.metadataUrl = s.metadataUrl.trim()
    if (!b || s.metadataXml !== b.metadataXml) block.metadataXml = s.metadataXml
    if (!b || s.entityId !== b.entityId) block.entityId = s.entityId.trim()
    if (!b || s.email !== b.email || s.name !== b.name)
      block.attributes = { email: s.email.trim(), name: s.name.trim() }
    if (!b || s.nameIdFormat !== b.nameIdFormat) block.nameIdFormat = s.nameIdFormat.trim()
    if (!b || s.signRequests !== b.signRequests) block.signRequests = s.signRequests
    if (!b || s.allowIdpInitiated !== b.allowIdpInitiated) block.allowIdpInitiated = s.allowIdpInitiated
    if (b && s.singleLogout !== b.singleLogout) block.singleLogout = s.singleLogout
    if (Object.keys(block).length || !was) out.saml = block
  } else if (f.kind === 'oauth2') {
    const o = f.oauth2
    const b = base?.oauth2
    const block: NonNullable<ProviderInput['oauth2']> = {}
    if (!b || o.authorizationEndpoint !== b.authorizationEndpoint)
      block.authorizationEndpoint = o.authorizationEndpoint.trim()
    if (!b || o.tokenEndpoint !== b.tokenEndpoint) block.tokenEndpoint = o.tokenEndpoint.trim()
    if (!b || o.userinfoEndpoint !== b.userinfoEndpoint) block.userinfoEndpoint = o.userinfoEndpoint.trim()
    if (!b || o.scopes !== b.scopes) block.scopes = words(o.scopes)
    if (!b || o.authMethod !== b.authMethod) block.authMethod = o.authMethod
    if (!b || o.clientId !== b.clientId) block.clientId = o.clientId.trim()
    if (o.secret !== null) block.clientSecret = o.secret
    const fields: NonNullable<NonNullable<ProviderInput['oauth2']>['fields']> = {}
    for (const k of ['subject', 'email', 'emailVerified', 'name'] as const)
      if (!b || o[k] !== b[k]) fields[k] = o[k].trim()
    if (Object.keys(fields).length) block.fields = fields
    if (Object.keys(block).length || !was) out.oauth2 = block
  } else {
    const g = f.github
    const b = base?.github
    const block: NonNullable<ProviderInput['github']> = {}
    if (!b || g.baseUrl !== b.baseUrl) block.baseUrl = g.baseUrl.trim()
    if (!b || g.clientId !== b.clientId) block.clientId = g.clientId.trim()
    if (g.secret !== null) block.clientSecret = g.secret
    if (Object.keys(block).length || !was) out.github = block
  }
  return out
}

// What a form in the dialog is given: `onDone` after a save, `onCancel` for its Cancel button, which asks first when
// something was entered. The form keeps `dirtyRef` and `busyRef` for the dialog.
interface FormProps {
  onDone: () => void
  onCancel: () => void
  dirtyRef: MutableRefObject<boolean>
  busyRef: MutableRefObject<boolean>
}

function ProviderForm({ initial, onDone, onCancel, dirtyRef, busyRef }: FormProps & { initial: AuthProvider | null }) {
  const api = useProviderApi()
  const org = api.tenant !== null
  const changed = useChanged()
  // An organization's setting is linked only for who has the tab it stands on.
  const maySee = can(useSession().data?.user, 'tenant.settings.read') || !org
  const [f, setF] = useState<F>(() => (initial ? formOf(initial) : blank()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const messageRef = useRef<HTMLParagraphElement>(null)
  const set = (patch: Partial<F>) => setF((x) => ({ ...x, ...patch }))
  const edit = initial !== null
  const input = inputOf(f, initial)
  // The site's trust switch is not an organization's: its provider vouches for its verified domains.
  if (org) delete input.mergeVerifiedEmail
  const dirty = Object.keys(input).length > 0
  // A new provider has something to send before anything is entered, so it is compared with the blank form.
  const [start] = useState(() => JSON.stringify(f))
  useTold(dirtyRef, edit ? dirty : JSON.stringify(f) !== start)
  useTold(busyRef, busy)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const saved = edit ? await api.patch(initial.id, input) : await api.create(input)
      changed()
      toast.success(edit ? tp.updated : tp.created)
      // Stored but not reachable: it stays off, and the person is told why.
      if (!edit && !saved.status.ok) toast.warning(tp.unreachable)
      onDone()
      return
    } catch (err) {
      setError(refusal(err))
      setTimeout(() => messageRef.current?.focus(), 0)
    }
    setBusy(false)
  }

  const slugField = (
    <Field
      label={tp.slug}
      requiredMark
      help={org ? tp.org.slugHelp : tp.slugHelp}
      value={f.slug}
      onChange={(e) => set({ slug: e.target.value })}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      maxLength={32}
      className="break-all"
    />
  )
  const kindField = (
    <div className="grid gap-1.5">
      <Label htmlFor="provider-kind">{tp.kind}</Label>
      <NativeSelect
        id="provider-kind"
        value={f.kind}
        disabled={edit}
        onChange={(e) => set({ kind: e.target.value as ProviderKind })}
      >
        {(org ? ORG_KINDS : KINDS).map((k) => (
          <option key={k} value={k}>
            {tp.kinds[k]}
          </option>
        ))}
      </NativeSelect>
      {edit && <p className="text-xs text-muted-foreground">{tp.kindFixed}</p>}
    </div>
  )
  const nameField = (
    <Field
      label={tp.name}
      requiredMark
      help={tp.nameHelp}
      value={f.name}
      onChange={(e) => set({ name: e.target.value })}
      maxLength={60}
      autoComplete="off"
    />
  )
  const form = (
    <form
      className="grid min-w-0 grid-cols-1 gap-4"
      onSubmit={(e) => void submit(e)}
      noValidate
      data-slot="provider-form"
    >
      <FormNotice focusRef={messageRef}>{error}</FormNotice>
      <fieldset className="grid min-w-0 grid-cols-1 gap-4">
        <legend className="pb-1 text-sm font-semibold">{tp.common}</legend>
        {!edit && slugField}
        {edit && <ReadOnly label={tp.slug} value={f.slug} />}
        {kindField}
        {/* An organization's own provider is its single sign-on: no class to choose. */}
        <div className={org ? 'hidden' : 'grid gap-1.5'}>
          <Label htmlFor="provider-class">{tp.classLabel}</Label>
          <NativeSelect
            id="provider-class"
            value={f.kind === 'github' || f.kind === 'oauth2' ? 'social' : f.class}
            disabled={edit || f.kind === 'github' || f.kind === 'oauth2'}
            onChange={(e) => set({ class: e.target.value as ProviderClass })}
          >
            <option value="social">{tp.classes.social}</option>
            <option value="sso">{tp.classes.sso}</option>
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{edit ? tp.classFixed : tp.classHelp}</p>
        </div>
        {initial?.template && (
          <p className="text-xs text-muted-foreground" data-slot="from-template">
            {tp.fromTemplate(templateName(initial.template))}
          </p>
        )}
        {nameField}
        <Field
          label={tp.order}
          help={tp.orderHelp}
          type="number"
          inputMode="numeric"
          value={f.order}
          onChange={(e) => set({ order: e.target.value })}
        />
        <SwitchField label={tp.enabledLabel} checked={f.enabled} onCheckedChange={(on) => set({ enabled: on })} />
        <p className="text-xs text-muted-foreground" data-slot="registration-note">
          {tp.registrationNote}
          {maySee && (
            <>
              {' '}
              <Link
                to={settingPath('registration.mode', (s, tab) => adminPath(s, tab, api.tenant), { org: !!api.tenant })}
                className="text-brand underline underline-offset-4"
              >
                {tp.registrationNoteLink}
              </Link>
            </>
          )}
        </p>
        {org ? (
          <p className="text-xs text-muted-foreground" data-slot="org-trust">
            {tp.org.trust}
          </p>
        ) : (
          <SwitchField
            label={tp.mergeVerifiedEmail}
            help={tp.mergeVerifiedEmailHelp}
            checked={f.mergeVerifiedEmail}
            onCheckedChange={(on) => set({ mergeVerifiedEmail: on })}
          />
        )}
      </fieldset>

      {f.kind === 'oidc' && <OidcFields f={f} set={set} initial={initial} />}
      {f.kind === 'saml' && <SamlFields f={f} set={set} initial={initial} />}
      {f.kind === 'github' && <GithubFields f={f} set={set} initial={initial} />}
      {f.kind === 'oauth2' && <OAuth2Fields f={f} set={set} initial={initial} />}

      {f.kind !== 'oauth2' && <GroupsFields f={f} set={set} />}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy && (edit ? tp.saving : tp.creating)} disabled={!dirty}>
          {edit ? tp.save : tp.create}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {tp.cancel}
        </Button>
      </div>
    </form>
  )
  const { site, host } = useAddresses()
  // A new provider starts with the guide; an existing one is edited in the plain form.
  if (edit) return form
  const g = tsg.sso
  const slug = f.slug.trim() || '<slug>'
  const kindSteps: GuideStepDef =
    f.kind === 'saml'
      ? {
          id: 'register',
          title: g.saml.title,
          outside: true,
          body: <p>{g.saml.body}</p>,
          copy: [
            { label: g.saml.acs, value: `${host}/api/auth/saml/${slug}/acs` },
            { label: g.saml.entity, value: `${site}/api/auth/saml/${slug}/metadata` },
            { label: g.saml.metadata, value: `${site}/api/auth/saml/${slug}/metadata` },
          ],
        }
      : f.kind === 'github'
        ? {
            id: 'register',
            title: g.github.title,
            outside: true,
            body: <p>{g.github.body}</p>,
            links: [{ label: g.github.open, href: 'https://github.com/settings/developers' }],
            copy: [{ label: g.github.redirect, value: `${host}/api/auth/github/${slug}/callback` }],
          }
        : f.kind === 'oauth2'
          ? {
              id: 'register',
              title: g.oauth2.title,
              outside: true,
              body: <p>{g.oauth2.body}</p>,
              copy: [{ label: g.oauth2.redirect, value: `${host}/api/auth/oauth2/${slug}/callback` }],
            }
          : {
              id: 'register',
              title: g.oidc.title,
              outside: true,
              body: <p>{g.oidc.body}</p>,
              copy: [{ label: g.oidc.redirect, value: `${host}/api/auth/oidc/${slug}/callback` }],
            }
  const steps: GuideStepDef[] = [
    {
      id: 'name',
      title: g.name.title,
      outside: false,
      body: <p>{g.name.body}</p>,
      children: (
        <>
          {slugField}
          {nameField}
          {kindField}
        </>
      ),
      ready: f.slug.trim() !== '' && f.name.trim() !== '',
      hint: g.name.needed,
    },
    kindSteps,
    {
      id: 'values',
      title: g.values.title,
      outside: false,
      body: <p>{g.values.body}</p>,
      children: (
        <>
          {f.kind === 'oidc' && <OidcFields f={f} set={set} initial={initial} />}
          {f.kind === 'saml' && <SamlFields f={f} set={set} initial={initial} />}
          {f.kind === 'github' && <GithubFields f={f} set={set} initial={initial} />}
          {f.kind === 'oauth2' && <OAuth2Fields f={f} set={set} initial={initial} />}
        </>
      ),
    },
    {
      id: 'create',
      title: g.create.title,
      outside: false,
      body: (
        <>
          <p>{g.create.body}</p>
          <FormNotice focusRef={messageRef}>{error}</FormNotice>
        </>
      ),
    },
  ]
  return (
    <GuideSwitch
      initial="guide"
      guide={
        <Guide
          title={g.title}
          intro={g.intro}
          steps={steps}
          finish={{ label: g.create.action, onClick: () => void submit(), pending: busy, disabled: !dirty }}
        />
      }
      form={form}
    />
  )
}

// How the provider's groups claim becomes synced groups (see "Groups from sign-in").
function GroupsFields({ f, set }: { f: F; set: (p: Partial<F>) => void }) {
  const tgp = tg.provider
  const [find, setFind] = useState('')
  const q = useDebounced(find.trim(), 200)
  const synced = useSyncedGroups(q)
  // The names of the groups seen in any search, so a chosen group keeps its name when the search moves on.
  const [names, setNames] = useState<Record<string, string>>({})
  const items = synced.data?.items
  const [seen, setSeen] = useState(items)
  if (items !== seen) {
    setSeen(items)
    if (items) setNames((old) => ({ ...old, ...Object.fromEntries(items.map((c) => [c.id, c.name])) }))
  }
  const g = f.groups
  const idpAdmins = useContext(IdpAdmins)
  const up = (p: Partial<F['groups']>) => set({ groups: { ...g, ...p } })
  const choices = items ?? []
  // Every synced group is in the list only when nothing was searched and there is no further page.
  const complete = synced.isSuccess && q === '' && !synced.data.next
  const labelOf = (id: string) => names[id] ?? (complete ? tgp.unknownGroup : id)
  const setRow = (i: number, p: Partial<{ value: string; groupId: string }>) =>
    up({ map: g.map.map((e, j) => (j === i ? { ...e, ...p } : e)) })
  const claimHelp = f.kind === 'oidc' ? tgp.claimOidcHelp : f.kind === 'saml' ? tgp.claimSamlHelp : tgp.claimGithubHelp
  // A GitHub provider's values are ids; what each stands for is shown beside it (the names the administrator keeps).
  const github = f.kind === 'github'
  const inUse = [
    ...new Set([...g.map.map((e) => e.value), ...lines(g.allow), ...lines(g.adminGroups)].filter((v) => v !== '')),
  ]
  const nameOf = (v: string) => g.labels[v]?.trim() ?? ''
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4" data-slot="groups-fields">
      <legend className="pb-1 text-sm font-semibold">{tgp.title}</legend>
      <p className="text-xs text-muted-foreground">{tgp.help}</p>
      <SwitchField label={tgp.enabled} checked={g.enabled} onCheckedChange={(on) => up({ enabled: on })} />
      {f.kind !== 'github' ? (
        <Field
          label={tgp.claim}
          help={claimHelp}
          value={g.claim}
          onChange={(e) => up({ claim: e.target.value })}
          autoComplete="off"
          spellCheck={false}
          maxLength={256}
          className="break-all"
        />
      ) : (
        <p className="text-xs text-muted-foreground">{claimHelp}</p>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="groups-missing">{tgp.missing}</Label>
        <NativeSelect
          id="groups-missing"
          value={g.missing}
          onChange={(e) => up({ missing: e.target.value as 'keep' | 'clear' })}
        >
          <option value="keep">{tgp.missingKeep}</option>
          <option value="clear">{tgp.missingClear}</option>
        </NativeSelect>
        <p className="text-xs text-muted-foreground">{tgp.missingHelp}</p>
      </div>
      {f.kind === 'oidc' && (g.overage || isEntraIssuer(f.oidc.issuer)) && (
        <SwitchField
          label={tgp.overage}
          help={tgp.overageHelp}
          checked={g.overage}
          onCheckedChange={(on) => up({ overage: on })}
        />
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="groups-allow">{tgp.allow}</Label>
        <Textarea
          id="groups-allow"
          value={g.allow}
          onChange={(e) => up({ allow: e.target.value })}
          rows={3}
          autoComplete="off"
          spellCheck={false}
          className="font-mono text-base break-all sm:text-sm"
          data-slot="groups-allow"
        />
        <p className="text-xs text-muted-foreground">{github ? tgp.allowHelpGithub : tgp.allowHelp}</p>
      </div>
      {/* Only a tenant's own provider, and only while the tenant has features.idpAdmins. */}
      {idpAdmins && (
        <div className="grid gap-1.5" data-slot="groups-admins">
          <Label htmlFor="groups-admins">{tgp.adminGroups}</Label>
          <Textarea
            id="groups-admins"
            value={g.adminGroups}
            onChange={(e) => up({ adminGroups: e.target.value })}
            rows={3}
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-base break-all sm:text-sm"
          />
          <p className="text-xs text-muted-foreground">{tgp.adminGroupsHelp}</p>
        </div>
      )}
      <div className="grid gap-2" data-slot="groups-map">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">
            {tgp.map} <span className="font-normal text-muted-foreground">({tgp.rows(g.map.length)})</span>
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{tgp.mapHelp}</p>
        {complete && choices.length === 0 && g.map.length === 0 && (
          <p className="text-xs text-muted-foreground">{tgp.noSynced}</p>
        )}
        {!(complete && choices.length === 0) && (
          <div className="grid gap-1">
            <Input
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label={tgp.findGroup}
              placeholder={tgp.findGroup}
              autoComplete="off"
              spellCheck={false}
              className="@xl:max-w-xs"
            />
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {synced.isSuccess && q !== '' && choices.length === 0
                ? tgp.findNone
                : synced.data?.next
                  ? tgp.findMore
                  : ''}
            </p>
          </div>
        )}
        {g.map.map((e, i) => (
          <div
            key={i}
            className={`grid min-w-0 gap-2 rounded-md border p-2 @xl:grid-cols-[1fr_1fr_auto] @xl:items-end ${CARD_EDGE}`}
            data-row={i}
          >
            <div className="grid gap-1">
              <Label htmlFor={`groups-value-${i}`} className="text-xs">
                {tgp.value}
              </Label>
              <Input
                id={`groups-value-${i}`}
                value={e.value}
                onChange={(ev) => setRow(i, { value: ev.target.value })}
                autoComplete="off"
                spellCheck={false}
                placeholder={github ? tgp.githubValuePlaceholder : undefined}
                className="break-all"
              />
              {github && nameOf(e.value) !== '' && (
                <span className="text-xs break-words text-muted-foreground" data-slot="groups-value-name">
                  {nameOf(e.value)}
                </span>
              )}
            </div>
            <div className="grid gap-1">
              <Label htmlFor={`groups-group-${i}`} className="text-xs">
                {tgp.group}
              </Label>
              <NativeSelect
                id={`groups-group-${i}`}
                value={e.groupId}
                onChange={(ev) => setRow(i, { groupId: ev.target.value })}
              >
                <option value="">{tgp.chooseGroup}</option>
                {e.groupId !== '' && !choices.some((c) => c.id === e.groupId) && (
                  <option value={e.groupId}>{labelOf(e.groupId)}</option>
                )}
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`${tgp.removeRow}: ${e.value}`}
              onClick={() => up({ map: g.map.filter((_, j) => j !== i) })}
            >
              <Trash2 aria-hidden="true" />
              {tgp.removeRow}
            </Button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => up({ map: [...g.map, { value: '', groupId: '' }] })}
          >
            <Plus aria-hidden="true" />
            {tgp.addRow}
          </Button>
        </div>
      </div>
      {github && inUse.length > 0 && (
        <div className="grid gap-2" data-slot="groups-names">
          <span className="text-sm font-medium">{tgp.names}</span>
          <p className="text-xs text-muted-foreground">{tgp.namesHelp}</p>
          {inUse.map((v, i) => (
            <div key={v} className="grid min-w-0 gap-1 @xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @xl:items-center">
              <Label htmlFor={`groups-name-${i}`} className="font-mono text-xs break-all">
                {v}
              </Label>
              <Input
                id={`groups-name-${i}`}
                value={g.labels[v] ?? ''}
                onChange={(ev) => up({ labels: { ...g.labels, [v]: ev.target.value } })}
                placeholder={tgp.namePlaceholder}
                maxLength={256}
                autoComplete="off"
              />
            </div>
          ))}
        </div>
      )}
    </fieldset>
  )
}

// Whether an issuer is Entra ID's (the public cloud's sign-in host, or a national cloud's): only then are the groups of an
// overage read from Microsoft Graph.
function isEntraIssuer(issuer: string): boolean {
  return /^https:\/\/login\.(microsoftonline\.(com|us)|partner\.microsoftonline\.cn)(\/|$)/i.test(issuer.trim())
}

// A value the server made, to be copied to the identity provider.
function ReadOnly({
  label,
  value,
  help,
  multiline,
}: {
  label: string
  value: string
  help?: string
  multiline?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="grid min-w-0 gap-1.5" data-readonly={label}>
      <Label>{label}</Label>
      <div className="flex min-w-0 flex-wrap gap-2">
        {multiline ? (
          <Textarea
            readOnly
            value={value}
            aria-label={label}
            wrapperClassName="flex-1 basis-56"
            className="font-mono text-xs break-all"
            rows={4}
            onFocus={(e) => e.currentTarget.select()}
          />
        ) : (
          <Input
            readOnly
            value={value}
            aria-label={label}
            className="min-w-0 flex-1 basis-56 font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        <CopyButton variant="outline" size="sm" copied={copied} words={tp} onClick={() => void copy()} />
      </div>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  )
}

// A secret the server never shows again: saved · change, clear.
function WriteOnly({
  label,
  help,
  stored,
  value,
  onChange,
  required,
}: {
  label: string
  help?: string
  stored: boolean
  value: string | null
  onChange: (v: string | null) => void
  required?: boolean
}) {
  const [replacing, setReplacing] = useState(false)
  let body: ReactNode
  if (stored && value === null && !replacing) {
    body = (
      <div className="flex flex-wrap items-center gap-2 text-sm" data-slot="secret-saved">
        <span>
          {tp.secretSaved} ·{' '}
          <button type="button" className="underline underline-offset-4" onClick={() => setReplacing(true)}>
            {tp.secretReplace}
          </button>
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange('')}>
          <Eraser aria-hidden="true" />
          {tp.secretClear}
        </Button>
      </div>
    )
  } else if (value === '' && !replacing) {
    body = (
      <p className="text-sm text-muted-foreground">
        {tp.secretWillClear} ·{' '}
        <button type="button" className="underline underline-offset-4" onClick={() => onChange(null)}>
          {tp.cancel}
        </button>
      </p>
    )
  } else {
    body = (
      <Input
        type="password"
        autoComplete="new-password"
        aria-label={label}
        aria-required={required ? true : undefined}
        placeholder={stored ? tp.secretKeep : tp.secretNone}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
      />
    )
  }
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label>
        {label}
        {required && <RequiredMark />}
      </Label>
      {body}
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  )
}

type Sub = { f: F; set: (p: Partial<F>) => void; initial: AuthProvider | null }

function OidcFields({ f, set, initial }: Sub) {
  const o = f.oidc
  const up = (p: Partial<F['oidc']>) => set({ oidc: { ...o, ...p } })
  // A template's issuer and addresses are its own; Apple's secret is signed by the server with the team's key.
  const fromTemplate = !!initial?.template
  const apple = initial?.template === 'apple'
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4">
      <legend className="pb-1 text-sm font-semibold">{tp.kinds.oidc}</legend>
      {fromTemplate ? (
        <ReadOnly label={tp.oidc.issuer} value={o.issuer} help={tp.templateFixed} />
      ) : (
        <Field
          label={tp.oidc.issuer}
          requiredMark
          help={tp.oidc.issuerHelp}
          value={o.issuer}
          onChange={(e) => up({ issuer: e.target.value })}
          autoComplete="off"
          spellCheck={false}
          className="break-all"
        />
      )}
      <Field
        label={tp.oidc.clientId}
        requiredMark
        help={apple ? tp.apple.clientIdHelp : undefined}
        value={o.clientId}
        onChange={(e) => up({ clientId: e.target.value })}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      {apple ? (
        <AppleFields
          value={f.apple}
          stored={initial?.apple?.hasKey === true}
          onChange={(a) => set({ apple: { ...f.apple, ...a } })}
        />
      ) : (
        <WriteOnly
          label={tp.oidc.clientSecret}
          help={fromTemplate ? undefined : tp.oidc.clientSecretHelp}
          stored={initial?.oidc?.hasSecret === true}
          value={o.secret}
          onChange={(v) => up({ secret: v })}
        />
      )}
      <Field
        label={tp.oidc.scopes}
        help={tp.oidc.scopesHelp}
        value={o.scopes}
        onChange={(e) => up({ scopes: e.target.value })}
        autoComplete="off"
        spellCheck={false}
      />
      {initial?.oidc && <ReadOnly label={tp.oidc.redirectUrl} value={initial.oidc.redirectUrl} />}
    </fieldset>
  )
}

function SamlFields({ f, set, initial }: Sub) {
  const s = f.saml
  const up = (p: Partial<F['saml']>) => set({ saml: { ...s, ...p } })
  const saved = initial?.saml
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4">
      <legend className="pb-1 text-sm font-semibold">{tp.kinds.saml}</legend>
      <Field
        label={tp.saml.metadataUrl}
        help={tp.saml.metadataUrlHelp}
        value={s.metadataUrl}
        onChange={(e) => up({ metadataUrl: e.target.value })}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      <div className="grid gap-1.5">
        <Label htmlFor="saml-xml">{tp.saml.metadataXml}</Label>
        <Textarea
          id="saml-xml"
          value={s.metadataXml}
          onChange={(e) => up({ metadataXml: e.target.value })}
          spellCheck={false}
          className="min-w-0 font-mono text-xs break-all"
          rows={4}
        />
      </div>
      <Field
        label={tp.saml.entityId}
        help={tp.saml.entityIdHelp}
        value={s.entityId}
        onChange={(e) => up({ entityId: e.target.value })}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      <div className="grid min-w-0 gap-3">
        <div>
          <h4 className="text-sm font-medium">{tp.saml.attributes}</h4>
          <p className="text-xs text-muted-foreground">{tp.saml.attributesHelp}</p>
        </div>
        <Field
          label={tp.saml.attrEmail}
          value={s.email}
          onChange={(e) => up({ email: e.target.value })}
          autoComplete="off"
          spellCheck={false}
        />
        <Field
          label={tp.saml.attrName}
          value={s.name}
          onChange={(e) => up({ name: e.target.value })}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <Field
        label={tp.saml.nameIdFormat}
        help={tp.saml.nameIdFormatHelp}
        value={s.nameIdFormat}
        onChange={(e) => up({ nameIdFormat: e.target.value })}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      <SwitchField
        label={tp.saml.signRequests}
        checked={s.signRequests}
        onCheckedChange={(on) => up({ signRequests: on })}
      />
      <SwitchField
        label={tp.saml.allowIdpInitiated}
        help={tp.saml.allowIdpInitiatedHelp}
        checked={s.allowIdpInitiated}
        onCheckedChange={(on) => up({ allowIdpInitiated: on })}
      />
      {saved && (
        <SwitchField
          label={tp.saml.singleLogout}
          help={tp.saml.singleLogoutHelp}
          checked={s.singleLogout}
          onCheckedChange={(on) => up({ singleLogout: on })}
        />
      )}
      {saved && (
        <div className={`grid min-w-0 gap-3 rounded-md border p-3 ${CARD_EDGE}`} data-slot="saml-readonly">
          <ReadOnly label={tp.saml.idpEntityId} value={saved.idpEntityId} />
          <ReadOnly label={tp.saml.entityId} value={saved.entityId} />
          <ReadOnly label={tp.saml.acsUrl} value={saved.acsUrl} help={tp.saml.acsHelp} />
          <ReadOnly label={tp.saml.metadataPath} value={saved.metadataPath} />
          <ReadOnly
            label={tp.saml.certificate}
            value={saved.certificate}
            multiline
            help={`${tp.saml.certificateHelp} ${tp.saml.certificateExpires(absoluteTime(saved.certificateExpires))}`}
          />
          <ReadOnly label={tp.saml.sloUrl} value={saved.sloUrl} help={tp.saml.sloUrlHelp} />
          <ReadOnly label={tp.saml.idpSloUrl} value={saved.idpSloUrl || tp.saml.idpSloNone} />
          <IdpCertificates certs={saved.idpCertificates} />
        </div>
      )}
      {saved && initial && <SamlRotation provider={initial} />}
    </fieldset>
  )
}

// The identity provider's signing certificates, by fingerprint: a response may be signed with any of them.
function IdpCertificates({ certs }: { certs: NonNullable<AuthProvider['saml']>['idpCertificates'] }) {
  if (certs.length === 0) return null
  return (
    <div className="grid min-w-0 gap-1" data-slot="idp-certificates">
      <span className="text-sm font-medium">{tp.saml.idpCertificates}</span>
      <p className="text-xs text-muted-foreground">{tp.saml.idpCertificatesHelp}</p>
      <ul className="grid gap-1">
        {certs.map((c) => (
          <li key={c.fingerprint} className="min-w-0 text-xs break-all text-muted-foreground">
            <span className="font-mono">{c.fingerprint}</span> · {tp.saml.certificateExpires(absoluteTime(c.expires))}
          </li>
        ))}
      </ul>
    </div>
  )
}

// Rotating this service's signing key: a next key is made and published in the metadata beside the current one, the
// identity provider is given time to read it, then it signs and the old one is dropped.
function SamlRotation({ provider }: { provider: AuthProvider }) {
  const api = useProviderApi()
  const changed = useChanged()
  const tr = tp.saml.rotation
  const [saml, setSaml] = useState(provider.saml)
  const [running, setRunning] = useState<'' | 'start' | 'finish' | 'finishNow' | 'cancel'>('')
  const busy = running !== ''
  const [error, setError] = useState('')
  // The server said it is too early: finishing then needs the administrator's word that the identity provider has it.
  const [early, setEarly] = useState(false)
  if (!saml) return null
  const next = saml.nextCertificate
  const act = async (
    what: 'start' | 'finish' | 'finishNow' | 'cancel',
    fn: () => Promise<AuthProvider>,
    done: string,
  ) => {
    setRunning(what)
    setError('')
    try {
      const p = await fn()
      setSaml(p.saml)
      setEarly(false)
      changed()
      toast.success(done)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'rotation_too_early') setEarly(true)
      else setError(refusal(e))
    } finally {
      setRunning('')
    }
  }
  return (
    <div className={`grid min-w-0 gap-3 rounded-md border p-3 ${CARD_EDGE}`} data-slot="saml-rotation">
      <div>
        <h4 className="text-sm font-medium">{tr.title}</h4>
        <p className="text-xs text-muted-foreground">
          {next ? tr.underWay(absoluteTime(saml.rotationStarted ?? '')) : tr.help}
        </p>
      </div>
      {next && (
        <ReadOnly
          label={tr.nextCertificate}
          value={next}
          multiline
          help={`${tr.nextHelp} ${tp.saml.certificateExpires(absoluteTime(saml.nextCertificateExpires ?? ''))}`}
        />
      )}
      {early && <p className="text-xs break-words text-muted-foreground">{tr.tooEarly}</p>}
      <div className="flex flex-wrap gap-2">
        {!next && (
          <Button
            type="button"
            variant="outline"
            busy={running === 'start' && tr.start}
            disabled={busy}
            onClick={() => void act('start', () => api.rotate(provider.id), tr.started)}
          >
            {tr.start}
          </Button>
        )}
        {next && !early && (
          <Button
            type="button"
            variant="outline"
            busy={running === 'finish' && tr.finish}
            disabled={busy}
            onClick={() => void act('finish', () => api.finishRotation(provider.id, false), tr.finished)}
          >
            {tr.finish}
          </Button>
        )}
        {next && early && (
          <Button
            type="button"
            variant="outline"
            busy={running === 'finishNow' && tr.finishNow}
            disabled={busy}
            onClick={() => void act('finishNow', () => api.finishRotation(provider.id, true), tr.finished)}
          >
            {tr.finishNow}
          </Button>
        )}
        {next && (
          <Button
            type="button"
            variant="outline"
            busy={running === 'cancel' && tr.cancel}
            disabled={busy}
            onClick={() => void act('cancel', () => api.cancelRotation(provider.id), tr.canceled)}
          >
            {tr.cancel}
          </Button>
        )}
      </div>
      <FormNotice>{error}</FormNotice>
    </div>
  )
}

function GithubFields({ f, set, initial }: Sub) {
  const g = f.github
  const up = (p: Partial<F['github']>) => set({ github: { ...g, ...p } })
  // The row of the GitHub App: its client is the App's, set where the App is.
  const app = initial?.github?.app === true
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4">
      <legend className="pb-1 text-sm font-semibold">{tp.kinds.github}</legend>
      {app && <p className="text-xs text-muted-foreground">{tp.github.appClient}</p>}
      <Field
        label={tp.github.baseUrl}
        help={tp.github.baseUrlHelp}
        value={g.baseUrl}
        onChange={(e) => up({ baseUrl: e.target.value })}
        disabled={app}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      <Field
        label={tp.github.clientId}
        requiredMark={!app}
        value={g.clientId}
        onChange={(e) => up({ clientId: e.target.value })}
        disabled={app}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      {!app && (
        <WriteOnly
          label={tp.github.clientSecret}
          required
          stored={initial?.github?.hasSecret === true}
          value={g.secret}
          onChange={(v) => up({ secret: v })}
        />
      )}
      {initial?.github && <ReadOnly label={tp.github.redirectUrl} value={initial.github.redirectUrl} />}
    </fieldset>
  )
}

function OAuth2Fields({ f, set, initial }: Sub) {
  const o = f.oauth2
  const to = tp.oauth2
  const up = (p: Partial<F['oauth2']>) => set({ oauth2: { ...o, ...p } })
  const text = (label: string, key: keyof F['oauth2'], help?: string, required = false) => (
    <Field
      label={label}
      help={help}
      requiredMark={required}
      value={String(o[key] ?? '')}
      onChange={(e) => up({ [key]: e.target.value } as Partial<F['oauth2']>)}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      className="break-all"
    />
  )
  return (
    <>
      <fieldset className="grid min-w-0 grid-cols-1 gap-4" data-slot="oauth2-fields">
        <legend className="pb-1 text-sm font-semibold">{tp.kinds.oauth2}</legend>
        <p className="text-xs text-muted-foreground">{to.help}</p>
        {text(to.authorizationEndpoint, 'authorizationEndpoint', to.endpointHelp, true)}
        {text(to.tokenEndpoint, 'tokenEndpoint', undefined, true)}
        {text(to.userinfoEndpoint, 'userinfoEndpoint', to.userinfoHelp, true)}
        {text(to.scopes, 'scopes', to.scopesHelp)}
        <div className="grid gap-1.5">
          <Label htmlFor="oauth2-method">{to.authMethod}</Label>
          <NativeSelect
            id="oauth2-method"
            value={o.authMethod}
            onChange={(e) => up({ authMethod: e.target.value as OAuth2AuthMethod })}
          >
            <option value="client_secret_basic">{to.methodBasic}</option>
            <option value="client_secret_post">{to.methodPost}</option>
          </NativeSelect>
          <p className="text-xs text-muted-foreground">{to.authMethodHelp}</p>
        </div>
        {text(to.clientId, 'clientId', undefined, true)}
        <WriteOnly
          label={to.clientSecret}
          required
          stored={initial?.oauth2?.hasSecret === true}
          value={o.secret}
          onChange={(v) => up({ secret: v })}
        />
        {initial?.oauth2 && <ReadOnly label={to.redirectUrl} value={initial.oauth2.redirectUrl} />}
      </fieldset>
      <fieldset className="grid min-w-0 grid-cols-1 gap-4" data-slot="oauth2-paths">
        <legend className="pb-1 text-sm font-semibold">{to.fields}</legend>
        <p className="text-xs text-muted-foreground">{to.fieldsHelp}</p>
        {text(to.subject, 'subject', to.subjectHelp, true)}
        {text(to.email, 'email')}
        {text(to.emailVerified, 'emailVerified', to.emailVerifiedHelp)}
        {text(to.name, 'name')}
      </fieldset>
    </>
  )
}

// --- adding one: a template, or a provider of one's own -----------------------------------

const TEMPLATE_NAMES: Record<string, string> = {
  google: 'Google',
  microsoft: 'Microsoft',
  apple: 'Apple',
  github: 'GitHub',
  'gitlab-com': 'GitLab.com',
}
const templateName = (id: string) => TEMPLATE_NAMES[id] ?? id

// "Add a sign-in method": first a template (the common ones, the rest under "More templates") or a custom provider,
// then the few fields that one needs.
function NewProvider({
  onDone,
  onCancel,
  mayDiscard,
  dirtyRef,
  busyRef,
}: FormProps & { mayDiscard: () => Promise<boolean> }) {
  const org = useProviderApi().tenant !== null
  // Templates are the site's social sign-in: an organization goes straight to its own provider.
  const [step, setStep] = useState<ProviderTemplate | 'pick' | 'custom'>(org ? 'custom' : 'pick')
  const title = step === 'pick' ? tp.pickTitle : step === 'custom' ? tp.createTitle : tp.templateTitle(step.name)
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className={step === 'pick' ? '' : 'sr-only'}>{tp.pickHelp}</DialogDescription>
      </DialogHeader>
      {step === 'pick' ? (
        <TemplatePicker onPick={setStep} onCustom={() => setStep('custom')} />
      ) : (
        <>
          {!org && (
            <div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void mayDiscard().then((may) => may && setStep('pick'))}
              >
                <ArrowLeft aria-hidden="true" />
                {tp.back}
              </Button>
            </div>
          )}
          {step === 'custom' ? (
            <ProviderForm initial={null} onDone={onDone} onCancel={onCancel} dirtyRef={dirtyRef} busyRef={busyRef} />
          ) : (
            <TemplateForm
              key={step.id}
              tm={step}
              onDone={onDone}
              onCancel={onCancel}
              dirtyRef={dirtyRef}
              busyRef={busyRef}
            />
          )}
        </>
      )}
    </>
  )
}

function TemplateTile({
  id,
  icon,
  name,
  help,
  onClick,
}: {
  id: string
  icon: string
  name: string
  help: string
  onClick: () => void
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onClick}
        data-template={id}
        className={`flex h-full w-full min-w-0 items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${CARD_EDGE}`}
      >
        <ProviderIcon icon={icon} className="mt-0.5 size-6 shrink-0" />
        <span className="min-w-0">
          <span className="block text-sm font-medium break-words">{name}</span>
          <span className="block text-xs break-words text-muted-foreground">{help}</span>
        </span>
      </button>
    </li>
  )
}

function TemplatePicker({ onPick, onCustom }: { onPick: (t: ProviderTemplate) => void; onCustom: () => void }) {
  const q = useProviderTemplates()
  const [more, setMore] = useState(false)
  if (q.isPending) return <PanelSkeleton rows={2} />
  if (q.isError)
    return (
      <ErrorState
        error={q.error}
        message={t.fmt.labeled(tp.loadFailed, q.error.message)}
        onRetry={() => void q.refetch()}
      />
    )
  const list = q.data.templates
  const tile = (tm: ProviderTemplate) => (
    <TemplateTile
      key={tm.id}
      id={tm.id}
      icon={tm.icon}
      name={tm.name}
      help={tp.templateHelp[tm.id] ?? tm.issuer}
      onClick={() => onPick(tm)}
    />
  )
  const rest = list.filter((x) => !x.common)
  const regions = [...new Set(rest.map((x) => x.region))]
  return (
    <div className="grid min-w-0 gap-4" data-slot="template-picker">
      <ul className="grid min-w-0 grid-cols-1 gap-2 @xl:grid-cols-2">{list.filter((x) => x.common).map(tile)}</ul>
      {rest.length > 0 && (
        <div className="grid min-w-0 gap-2">
          <div>
            <Button type="button" variant="outline" size="sm" aria-expanded={more} onClick={() => setMore((m) => !m)}>
              {more ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              {tp.moreTemplates}
            </Button>
          </div>
          <Reveal open={more}>
            <div className="grid min-w-0 gap-2">
              {regions.map((r) => (
                <section key={r} className="grid min-w-0 gap-2" data-region={r}>
                  <h4 className="text-xs font-medium text-muted-foreground">{tp.regions[r] ?? r}</h4>
                  <ul className="grid min-w-0 grid-cols-1 gap-2 @xl:grid-cols-2">
                    {rest.filter((x) => x.region === r).map(tile)}
                  </ul>
                </section>
              ))}
            </div>
          </Reveal>
        </div>
      )}
      <ul className="grid min-w-0 grid-cols-1">
        <TemplateTile id="custom" icon="preset:key" name={tp.custom} help={tp.customHelp} onClick={onCustom} />
      </ul>
    </div>
  )
}

// A provider from a template: its slug and name (the template's by default), and its client.
function TemplateForm({ tm, onDone, onCancel, dirtyRef, busyRef }: FormProps & { tm: ProviderTemplate }) {
  const changed = useChanged()
  const apple = tm.secret === 'apple'
  const [slug, setSlug] = useState<string>(tm.id)
  const [name, setName] = useState(tm.name)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [keys, setKeys] = useState<F['apple']>({ teamId: '', keyId: '', privateKey: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const messageRef = useRef<HTMLParagraphElement>(null)
  const redirect = `${useAddresses().host}/api/auth/${tm.kind}/${slug.trim() || tm.id}/callback`
  const ready =
    slug.trim() !== '' &&
    name.trim() !== '' &&
    clientId.trim() !== '' &&
    (apple ? keys.teamId.trim() !== '' && keys.keyId.trim() !== '' && !!keys.privateKey : secret !== '')
  useTold(busyRef, busy)
  useTold(
    dirtyRef,
    slug !== tm.id || name !== tm.name || !!(clientId || secret || keys.teamId || keys.keyId || keys.privateKey),
  )

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy || !ready) return
    setBusy(true)
    setError('')
    const input: ProviderInput = { template: tm.id, slug: slug.trim(), name: name.trim(), clientId: clientId.trim() }
    if (apple) input.apple = { teamId: keys.teamId.trim(), keyId: keys.keyId.trim(), privateKey: keys.privateKey ?? '' }
    else input.clientSecret = secret
    try {
      const saved = await adminApi.createAuthProvider(input)
      changed()
      toast.success(tp.created)
      if (!saved.status.ok) toast.warning(tp.unreachable)
      onDone()
      return
    } catch (err) {
      setError(refusal(err))
      setTimeout(() => messageRef.current?.focus(), 0)
    }
    setBusy(false)
  }

  const slugField = (
    <Field
      label={tp.slug}
      requiredMark
      help={tp.slugHelp}
      value={slug}
      onChange={(e) => setSlug(e.target.value)}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      maxLength={32}
    />
  )
  const nameField = (
    <Field
      label={tp.name}
      requiredMark
      help={tp.nameHelp}
      value={name}
      onChange={(e) => setName(e.target.value)}
      maxLength={60}
      autoComplete="off"
    />
  )
  const credentialFields = (
    <>
      <Field
        label={tp.oidc.clientId}
        requiredMark
        help={apple ? tp.apple.clientIdHelp : undefined}
        value={clientId}
        onChange={(e) => setClientId(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="break-all"
      />
      {apple ? (
        <AppleFields value={keys} stored={false} onChange={(a) => setKeys((k) => ({ ...k, ...a }))} />
      ) : (
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor={`template-secret-${tm.id}`}>
            {tp.oidc.clientSecret}
            <RequiredMark />
          </Label>
          <Input
            id={`template-secret-${tm.id}`}
            type="password"
            autoComplete="new-password"
            aria-required
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </div>
      )}
    </>
  )
  const form = (
    <form
      className="grid min-w-0 grid-cols-1 gap-4"
      onSubmit={(e) => void submit(e)}
      noValidate
      data-slot="template-form"
      data-template={tm.id}
    >
      <div className="flex min-w-0 items-start gap-3">
        <ProviderIcon icon={tm.icon} className="mt-0.5 size-6 shrink-0" />
        <p className="min-w-0 text-xs break-words text-muted-foreground">{tp.templateHelp[tm.id] ?? tm.issuer}</p>
      </div>
      <FormNotice focusRef={messageRef}>{error}</FormNotice>
      {slugField}
      {nameField}
      <ReadOnly label={tp.oidc.redirectUrl} value={redirect} help={tp.redirectHint} />
      {credentialFields}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy && tp.creating} disabled={!ready}>
          {tp.create}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {tp.cancel}
        </Button>
      </div>
    </form>
  )
  const g = tsg.sso.template
  const consoleUrl = TEMPLATE_CONSOLES[tm.id]
  const steps: GuideStepDef[] = [
    {
      id: 'register',
      title: g.register(tm.name),
      outside: true,
      body: (
        <>
          <p>{tp.templateHelp[tm.id] ?? tm.issuer}</p>
          <p>{g.registerBody}</p>
        </>
      ),
      links: consoleUrl ? [{ label: g.open(tm.name), href: consoleUrl }] : [],
      copy: [{ label: tp.oidc.redirectUrl, value: redirect }],
      children: slugField,
    },
    {
      id: 'values',
      title: g.values,
      outside: false,
      body: <p>{g.valuesBody}</p>,
      children: (
        <>
          {nameField}
          {credentialFields}
        </>
      ),
      ready,
      hint: tsg.sso.values.body,
    },
    {
      id: 'create',
      title: tsg.sso.create.title,
      outside: false,
      body: (
        <>
          <p>{tsg.sso.create.body}</p>
          <FormNotice focusRef={messageRef}>{error}</FormNotice>
        </>
      ),
    },
  ]
  return (
    <GuideSwitch
      initial="guide"
      guide={
        <Guide
          title={g.title(tm.name)}
          intro={tsg.sso.intro}
          steps={steps}
          finish={{ label: tp.create, onClick: () => void submit(), pending: busy, disabled: !ready }}
        />
      }
      form={form}
    />
  )
}

// Where each template's application is made (the developer pages of the provider).
const TEMPLATE_CONSOLES: Record<string, string> = {
  google: 'https://console.cloud.google.com/apis/credentials',
  microsoft: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  apple: 'https://developer.apple.com/account/resources/identifiers/list/serviceId',
  github: 'https://github.com/settings/developers',
  'gitlab-com': 'https://gitlab.com/-/user_settings/applications',
}

// Sign in with Apple's client secret is signed by the server: the team id, the key id and the key (.p8), which is
// write-only once stored.
function AppleFields({
  value,
  stored,
  onChange,
}: {
  value: F['apple']
  stored: boolean
  onChange: (a: Partial<F['apple']>) => void
}) {
  const ta = tp.apple
  const [replacing, setReplacing] = useState(!stored)
  const fileRef = useRef<HTMLInputElement>(null)
  const read = async (file: File | undefined) => {
    if (file) onChange({ privateKey: await file.text() })
  }
  return (
    <div className="grid min-w-0 gap-4" data-slot="apple-fields">
      <Field
        label={ta.teamId}
        requiredMark
        help={ta.teamIdHelp}
        value={value.teamId}
        onChange={(e) => onChange({ teamId: e.target.value })}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={10}
      />
      <Field
        label={ta.keyId}
        requiredMark
        help={ta.keyIdHelp}
        value={value.keyId}
        onChange={(e) => onChange({ keyId: e.target.value })}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={10}
      />
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="apple-key">
          {ta.privateKey}
          <RequiredMark />
        </Label>
        {!replacing ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" data-slot="secret-saved">
            <span>
              {ta.keySaved} ·{' '}
              <button type="button" className="underline underline-offset-4" onClick={() => setReplacing(true)}>
                {ta.keyReplace}
              </button>
            </span>
          </div>
        ) : (
          <>
            <Textarea
              id="apple-key"
              data-secret=""
              value={value.privateKey ?? ''}
              onChange={(e) => onChange({ privateKey: e.target.value === '' ? null : e.target.value })}
              spellCheck={false}
              autoComplete="off"
              placeholder="-----BEGIN PRIVATE KEY-----"
              className="min-w-0 font-mono text-xs break-all"
              rows={4}
            />
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".p8,.pem,.txt,text/plain"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => void read(e.target.files?.[0])}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <FileKey aria-hidden="true" />
                {ta.chooseFile}
              </Button>
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">{ta.privateKeyHelp}</p>
      </div>
    </div>
  )
}
