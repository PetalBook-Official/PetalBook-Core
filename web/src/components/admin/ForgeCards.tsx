import { useState, type FormEvent } from 'react'
import { Pencil, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  useAdminForge,
  useAdminConnectionProviders,
  useCheckAdminForge,
  useCreateAdminForge,
  useDeleteAdminForge,
  usePatchAdminForge,
} from '@/api/admin'
import { ApiError } from '@/api/client'
import type { AdminForge, AdminProviderRow } from '@/api/types'
import { BrandIcon } from '@/components/brand/BrandIcon'
import { Field, FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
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
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tf } from '@/i18n/forge'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { CARD_EDGE } from '@/lib/density'

// The hosts an administrator sets up with an OAuth application (GitLab, Gitea, Forgejo, Codeberg), one card
// each, and the form to add one (docs/api.md, "Connections to GitLab and Gitea"). GitHub's App and a plain Git
// address have their own place in "Storage & sync"; every other provider of the server is a card here.
export function ForgeCards() {
  const list = useAdminConnectionProviders()
  const [adding, setAdding] = useState(false)
  if (list.isPending) return <SectionSkeleton />
  if (list.isError)
    return (
      <ErrorState
        error={list.error}
        message={t.fmt.labeled(tf.admin.loadFailed, list.error.message)}
        onRetry={() => void list.refetch()}
      />
    )
  const hosts = list.data.providers.filter((p) => p.type !== 'github' && p.type !== 'git')
  return (
    <section aria-labelledby="forge-title" className="flex flex-col gap-4" data-testid="forge-cards">
      <div className="space-y-1">
        <h3 id="forge-title" className="text-sm font-medium">
          {tf.admin.title}
        </h3>
        <p className="text-sm text-muted-foreground">{tf.admin.intro}</p>
      </div>
      <Reveal open={hosts.length === 0 && !adding}>
        {hosts.length === 0 && !adding && <p className="text-sm text-muted-foreground">{tf.admin.none}</p>}
      </Reveal>
      {hosts.map((h) => (
        <ForgeCard key={h.id} row={h} />
      ))}
      <Reveal open={adding}>
        {adding && <AddForge callback={list.data.linkCallback} onDone={() => setAdding(false)} />}
      </Reveal>
      <Reveal open={!adding}>
        {!adding && (
          <div>
            <Button type="button" variant="outline" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {tf.admin.add}
            </Button>
          </div>
        )}
      </Reveal>
    </section>
  )
}

// The way an administrator's request failed, in words: the reason of a refused configuration first, then the
// code, then what the server said.
function explain(e: unknown): string {
  if (!(e instanceof ApiError)) return tf.admin.errors.failed
  const body = (e.body ?? {}) as { reason?: unknown }
  const reasons = tf.admin.errors.reasons as Record<string, string>
  const codes = tf.admin.errors.codes as Record<string, string>
  if (typeof body.reason === 'string' && Object.hasOwn(reasons, body.reason)) return reasons[body.reason]
  const code = e.code as string
  return Object.hasOwn(codes, code) ? codes[code] : e.message || tf.admin.errors.failed
}

function ForgeCard({ row }: { row: AdminProviderRow }) {
  const view = useAdminForge(row.id)
  if (view.isPending) return <SectionSkeleton />
  if (view.isError)
    return (
      <ErrorState
        error={view.error}
        message={t.fmt.labeled(tf.admin.loadFailed, view.error.message)}
        onRetry={() => void view.refetch()}
      />
    )
  return <ForgeDetails forge={view.data} />
}

function partialText(p: AdminForge['partialSync']): string {
  return p === 'yes' ? tf.admin.partialYes : p === 'no' ? tf.admin.partialNo : tf.admin.partialUnknown
}

function ForgeDetails({ forge }: { forge: AdminForge }) {
  const patch = usePatchAdminForge(forge.id)
  const check = useCheckAdminForge(forge.id)
  const remove = useDeleteAdminForge(forge.id)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(forge.name)
  const [clientId, setClientId] = useState(forge.clientId)
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const inUse = forge.spaces > 0 || forge.connections > 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (patch.isPending) return
    setError('')
    try {
      await patch.mutateAsync({
        ...(name.trim() !== forge.name ? { name: name.trim() } : {}),
        ...(clientId.trim() !== forge.clientId ? { clientId: clientId.trim() } : {}),
        ...(secret ? { clientSecret: secret } : {}),
      })
      setSecret('')
      setEditing(false)
      toast.success(tf.admin.saved)
    } catch (err) {
      setError(explain(err))
    } finally {
      // The mutation holds the request, the secret included: let go of it.
      patch.reset()
    }
  }
  const recheck = async () => {
    try {
      await check.mutateAsync()
      toast.success(tf.admin.checked)
    } catch (err) {
      toast.error(explain(err))
    }
  }
  const doRemove = async () => {
    try {
      await remove.mutateAsync()
      setConfirm(false)
      toast.success(tf.admin.removed)
    } catch (err) {
      setConfirm(false)
      toast.error(explain(err))
    }
  }

  return (
    <SettingsSection
      title={forge.name}
      id={`forge-${forge.id}-title`}
      icon={<BrandIcon type={forge.type} className="size-5" />}
    >
      <div className={`grid grid-cols-1 gap-2 rounded-lg border p-3 text-sm ${CARD_EDGE}`} data-provider={forge.id}>
        <p className="flex flex-wrap items-center gap-2 font-medium break-all">
          {forge.host}
          <Badge variant={forge.configured ? 'secondary' : 'destructive'}>
            {forge.configured ? tf.admin.stateOk : tf.admin.stateDown}
          </Badge>
        </p>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs @xl:grid-cols-[auto_minmax(0,1fr)]">
          <dt className="text-muted-foreground">{tf.admin.partial}</dt>
          <dd className="break-words">{partialText(forge.partialSync)}</dd>
          <dt className="text-muted-foreground">{tf.admin.versionLabel}</dt>
          <dd className="break-words">{forge.version || tf.admin.versionUnknown}</dd>
          <dt className="text-muted-foreground">{tf.admin.clientId}</dt>
          <dd className="font-mono break-all">{forge.clientId}</dd>
          <dt className="text-muted-foreground">{tf.admin.scopesLabel}</dt>
          <dd className="break-words">{tf.admin.scopes(forge.scopes)}</dd>
        </dl>
        <p className="text-xs">{tf.admin.usage(forge.spaces, forge.connections)}</p>
        {!forge.configured && (
          <p
            role="alert"
            className={`rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs break-words ${CARD_EDGE}`}
          >
            {tf.admin.notConfigured}
          </p>
        )}
        <div className="grid grid-cols-1 gap-1 text-xs text-muted-foreground">
          <p>{tf.admin.callbackHelp}</p>
          <code className="font-mono break-all select-all">{forge.callbackUrl || tf.admin.noPublicUrl}</code>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={check.isPending} onClick={() => void recheck()}>
            {check.isPending ? <Spinner /> : <RefreshCw aria-hidden="true" />}
            {check.isPending ? tf.admin.checking : tf.admin.check}
          </Button>
          {forge.checked && (
            <span className="text-xs text-muted-foreground">
              {t.fmt.labeled(tf.admin.checkedAt, absoluteTime(forge.checked))}
            </span>
          )}
        </div>
      </div>

      <Reveal open={editing}>
        {editing && (
          <form
            className="grid grid-cols-1 gap-4"
            onSubmit={(e) => void submit(e)}
            noValidate
            data-testid="forge-edit-form"
          >
            <Field
              label={tf.admin.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              className="w-full min-w-0"
            />
            <Field
              label={tf.admin.clientId}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="w-full min-w-0"
            />
            <Field
              label={tf.admin.clientSecret}
              help={forge.hasSecret ? tf.admin.secretKept : tf.admin.secretHelp}
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={forge.hasSecret ? '••••••••' : ''}
              autoComplete="new-password"
              className="w-full min-w-0"
            />
            <FormNotice>{error}</FormNotice>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={patch.isPending}>
                {patch.isPending ? <Spinner /> : <Save aria-hidden="true" />}
                {patch.isPending ? tf.admin.saving : tf.admin.save}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {tf.admin.cancel}
              </Button>
            </div>
          </form>
        )}
      </Reveal>
      <Reveal open={!editing}>
        {!editing && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              {tf.admin.edit}
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirm(true)}>
              <Trash2 aria-hidden="true" />
              {tf.admin.remove}
            </Button>
          </div>
        )}
      </Reveal>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tf.admin.removeTitle(forge.name)}</AlertDialogTitle>
            <AlertDialogDescription>
              {inUse ? tf.admin.removeBlocked(forge.spaces, forge.connections) : tf.admin.removeDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tf.admin.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending || inUse}
              onClick={() => void doRemove()}
            >
              {tf.admin.remove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

// The kinds of host an administrator can add; the server names no other.
const KINDS = [
  { type: 'gitlab', label: () => tf.admin.typeGitLab },
  { type: 'gitea', label: () => tf.admin.typeGitea },
] as const

// callback is the server's address a host's application sends people back to, {id} standing for the id ("" without a
// public address): the server makes it from the same path as its route, so the hint cannot drift from it.
function AddForge({ callback, onDone }: { callback: string; onDone: () => void }) {
  const create = useCreateAdminForge()
  const [type, setType] = useState<string>(KINDS[0].type)
  const [id, setId] = useState('')
  const [host, setHost] = useState('')
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (create.isPending) return
    setError('')
    if (!id.trim() || !host.trim() || !clientId.trim() || !secret) return setError(tf.admin.needFields)
    try {
      await create.mutateAsync({
        id: id.trim(),
        type,
        host: host.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        clientId: clientId.trim(),
        clientSecret: secret,
      })
      setSecret('')
      toast.success(tf.admin.saved)
      onDone()
    } catch (err) {
      setError(explain(err))
    } finally {
      create.reset()
    }
  }
  const typeField = (
    <div className="grid gap-1.5">
      <Label htmlFor="forge-type">{tf.admin.typeLabel}</Label>
      <select
        id="forge-type"
        value={type}
        onChange={(e) => setType(e.target.value)}
        className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
      >
        {KINDS.map((k) => (
          <option key={k.type} value={k.type}>
            {k.label()}
          </option>
        ))}
      </select>
    </div>
  )
  const hostField = (
    <Field
      label={tf.admin.host}
      help={tf.admin.hostHelp}
      value={host}
      onChange={(e) => setHost(e.target.value)}
      autoComplete="off"
      spellCheck={false}
      className="w-full min-w-0"
    />
  )
  const idField = (
    <Field
      label={tf.admin.id}
      help={tf.admin.idHelp}
      value={id}
      onChange={(e) => setId(e.target.value.toLowerCase())}
      autoComplete="off"
      spellCheck={false}
      className="w-full min-w-0"
    />
  )
  const nameField = (
    <Field
      label={tf.admin.name}
      help={tf.admin.nameHelp}
      value={name}
      onChange={(e) => setName(e.target.value)}
      autoComplete="off"
      className="w-full min-w-0"
    />
  )
  const clientIdField = (
    <Field
      label={tf.admin.clientId}
      value={clientId}
      onChange={(e) => setClientId(e.target.value)}
      autoComplete="off"
      spellCheck={false}
      className="w-full min-w-0"
    />
  )
  const secretField = (
    <Field
      label={tf.admin.clientSecret}
      help={tf.admin.secretHelp}
      type="password"
      value={secret}
      onChange={(e) => setSecret(e.target.value)}
      autoComplete="new-password"
      className="w-full min-w-0"
    />
  )
  const form = (
    <form
      className={`grid grid-cols-1 gap-4 rounded-lg border p-3 ${CARD_EDGE}`}
      onSubmit={(e) => void submit(e)}
      noValidate
      data-testid="forge-add-form"
    >
      <div className="grid gap-1">
        <h4 className="text-sm font-medium">{tf.admin.addTitle}</h4>
        <p className="text-xs text-muted-foreground">{tf.admin.addHelp}</p>
      </div>
      {typeField}
      {hostField}
      {idField}
      {nameField}
      {clientIdField}
      {secretField}
      <div className="grid grid-cols-1 gap-1 text-xs text-muted-foreground">
        <p>{tf.admin.callbackHelp}</p>
        <code className="font-mono break-all select-all" data-testid="forge-add-callback">
          {callback ? callback.replace('{id}', id || '<id>') : tf.admin.noPublicUrl}
        </code>
      </div>
      <FormNotice>{error}</FormNotice>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? <Spinner /> : <Save aria-hidden="true" />}
          {create.isPending ? tf.admin.saving : tf.admin.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {tf.admin.cancel}
        </Button>
      </div>
    </form>
  )
  const g = tsg.forge
  const address = callback ? callback.replace('{id}', id || '<id>') : ''
  const settings =
    host.trim() === ''
      ? ''
      : `https://${host.trim()}/${type === 'gitea' ? 'user/settings/applications' : '-/user_settings/applications'}`
  const steps: GuideStepDef[] = [
    {
      id: 'host',
      title: g.host.title,
      outside: false,
      body: <p>{g.host.body}</p>,
      children: (
        <>
          {typeField}
          {hostField}
          {idField}
          {nameField}
        </>
      ),
      ready: host.trim() !== '' && id.trim() !== '',
      hint: g.host.needed,
    },
    {
      id: 'register',
      title: g.register.title,
      outside: true,
      body: <p>{g.register.body}</p>,
      links: settings ? [{ label: g.register.open, href: settings }] : [],
      copy: address ? [{ label: g.register.callback, value: address }] : [],
      ...(address ? {} : { children: <p className="text-xs text-muted-foreground">{g.register.noPublic}</p> }),
    },
    {
      id: 'keys',
      title: g.keys.title,
      outside: false,
      body: <p>{g.keys.body}</p>,
      children: (
        <>
          {clientIdField}
          {secretField}
        </>
      ),
      ready: clientId.trim() !== '' && secret !== '',
      hint: g.keys.needed,
    },
    {
      id: 'save',
      title: g.save.title,
      outside: false,
      body: (
        <>
          <p>{g.save.body}</p>
          <FormNotice>{error}</FormNotice>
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
          finish={{ label: g.save.action, onClick: () => void submit(), pending: create.isPending }}
        />
      }
      form={form}
    />
  )
}
