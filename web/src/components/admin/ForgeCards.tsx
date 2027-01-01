import { useState, type FormEvent } from 'react'
import { RefreshCw, Save, Trash2 } from 'lucide-react'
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
import { ErrorState } from '@/components/common'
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
import { HelpPopover } from '@/components/ui/list-toolbar'
import { tg } from '@/i18n/github'
import { Address, Fact, LineMenu, platformState, ReplaceRow, Warning } from './connectionParts'
import { LineSkeleton } from './GitHubLine'
import { SettingLine } from './SettingsPanel'

// The hosts an administrator sets up with an OAuth application (GitLab, Gitea, Forgejo, Codeberg), one line each in
// the list of "Storage & sync" (docs/api.md, "Connections to GitLab and Gitea"). GitHub's App and a plain Git address
// have their own place; every other provider of the server is a line here.
export function ForgeCards() {
  const list = useAdminConnectionProviders()
  if (list.isPending) return <LineSkeleton />
  if (list.isError)
    return (
      <li className="px-3 py-1">
        <ErrorState
          error={list.error}
          message={t.fmt.labeled(tf.admin.loadFailed, list.error.message)}
          onRetry={() => void list.refetch()}
        />
      </li>
    )
  const hosts = list.data.providers.filter((p) => p.type !== 'github' && p.type !== 'git')
  return hosts.map((h) => <ForgeLine key={h.id} row={h} />)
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

function ForgeLine({ row }: { row: AdminProviderRow }) {
  const view = useAdminForge(row.id)
  if (view.isPending) return <LineSkeleton />
  if (view.isError)
    return (
      <li className="px-3 py-1">
        <ErrorState
          error={view.error}
          message={t.fmt.labeled(tf.admin.loadFailed, view.error.message)}
          onRetry={() => void view.refetch()}
        />
      </li>
    )
  return <ForgeDetails forge={view.data} />
}

function partialText(p: AdminForge['partialSync']): string {
  return p === 'yes' ? tf.admin.partialYes : p === 'no' ? tf.admin.partialNo : tf.admin.partialUnknown
}

// What is typed and not saved. A member that is there is a field that is open.
interface Draft {
  name?: string
  clientId?: string
  secret?: string
}

function ForgeDetails({ forge }: { forge: AdminForge }) {
  const patch = usePatchAdminForge(forge.id)
  const check = useCheckAdminForge(forge.id)
  const remove = useDeleteAdminForge(forge.id)
  const [draft, setDraft] = useState<Draft>({})
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const inUse = forge.spaces > 0 || forge.connections > 0
  const name = draft.name ?? forge.name
  const clientId = draft.clientId ?? forge.clientId
  const secret = draft.secret ?? ''
  const change = {
    ...(name.trim() !== forge.name ? { name: name.trim() } : {}),
    ...(clientId.trim() !== forge.clientId ? { clientId: clientId.trim() } : {}),
    ...(secret ? { clientSecret: secret } : {}),
  }
  const changed = Object.keys(change).length > 0
  const put = (p: Draft) => setDraft((d) => ({ ...d, ...p }))
  const drop = (key: keyof Draft) =>
    setDraft((d) => {
      const next = { ...d }
      delete next[key]
      return next
    })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (patch.isPending || !changed) return
    setError('')
    try {
      await patch.mutateAsync(change)
      setDraft({})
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
  const checkButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      busy={check.isPending && tf.admin.checking}
      onClick={() => void recheck()}
    >
      <RefreshCw aria-hidden="true" />
      {tf.admin.check}
    </Button>
  )

  return (
    <SettingLine
      rowId={`forge:${forge.id}`}
      settingKey={`forge:${forge.id}`}
      titleId={`forge-${forge.id}-title`}
      icon={<BrandIcon type={forge.type} className="size-5" />}
      name={forge.name}
      {...platformState(true, !forge.configured || !forge.callbackUrl || !!error)}
      changed={changed}
      undoDisabled={patch.isPending}
      onUndo={() => {
        setDraft({})
        setError('')
      }}
      message={null}
      openNow={!!error}
      foot={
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
                busy={remove.isPending && tf.admin.remove}
                disabled={inUse}
                onClick={() => void doRemove()}
              >
                {tf.admin.remove}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      }
    >
      <div className="@container grid min-w-0 grid-cols-1 gap-3" data-provider={forge.id}>
        {!forge.configured && <Warning>{tf.admin.notConfigured}</Warning>}
        {!forge.callbackUrl && <Warning>{tf.admin.noPublicUrl}</Warning>}
        <form
          className="grid grid-cols-1 gap-3"
          onSubmit={(e) => void submit(e)}
          noValidate
          data-testid="forge-edit-form"
        >
          <div className="grid grid-cols-1">
            <Fact
              label={tf.admin.host}
              action={
                <div className="flex items-center">
                  <HelpPopover>
                    <p>{tf.admin.intro}</p>
                  </HelpPopover>
                  <LineMenu
                    items={[
                      {
                        label: tf.admin.remove,
                        icon: <Trash2 aria-hidden="true" />,
                        destructive: true,
                        onSelect: () => setConfirm(true),
                      },
                    ]}
                  />
                </div>
              }
            >
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium">{forge.host}</span>
                <Badge variant={forge.configured ? 'secondary' : 'destructive'}>
                  {forge.configured ? tf.admin.stateOk : tf.admin.stateDown}
                </Badge>
              </span>
            </Fact>
            <ReplaceRow
              label={tf.admin.name}
              value={forge.name}
              editing={draft.name !== undefined}
              onReplace={() => put({ name: forge.name })}
              onCancel={() => drop('name')}
            >
              <Field
                label={tf.admin.name}
                value={name}
                onChange={(e) => put({ name: e.target.value })}
                autoComplete="off"
                className="w-full min-w-0"
              />
            </ReplaceRow>
            <ReplaceRow
              label={tf.admin.clientId}
              value={<span className="font-mono text-xs break-all">{forge.clientId}</span>}
              editing={draft.clientId !== undefined}
              onReplace={() => put({ clientId: forge.clientId })}
              onCancel={() => drop('clientId')}
            >
              <Field
                label={tf.admin.clientId}
                value={clientId}
                onChange={(e) => put({ clientId: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                className="w-full min-w-0"
              />
            </ReplaceRow>
            <ReplaceRow
              label={tf.admin.clientSecret}
              value={forge.hasSecret ? tg.admin.secretSaved : tg.admin.unset}
              empty={!forge.hasSecret}
              editing={draft.secret !== undefined}
              onReplace={() => put({ secret: '' })}
              onCancel={() => drop('secret')}
            >
              <Field
                label={tf.admin.clientSecret}
                help={forge.hasSecret ? tf.admin.secretKept : tf.admin.secretHelp}
                type="password"
                value={secret}
                onChange={(e) => put({ secret: e.target.value })}
                placeholder={forge.hasSecret ? '••••••••' : ''}
                autoComplete="new-password"
                className="w-full min-w-0"
              />
            </ReplaceRow>
            <Fact label={tg.admin.usage}>{tf.admin.usage(forge.spaces, forge.connections)}</Fact>
            <Fact label={tf.admin.partial}>{partialText(forge.partialSync)}</Fact>
            <Fact label={tf.admin.versionLabel}>{forge.version || tf.admin.versionUnknown}</Fact>
            <Fact label={tf.admin.scopesLabel}>{tf.admin.scopes(forge.scopes)}</Fact>
            {forge.checked ? (
              <Fact label={tf.admin.checkedAt} action={checkButton}>
                {absoluteTime(forge.checked)}
              </Fact>
            ) : (
              <div className="py-1">{checkButton}</div>
            )}
          </div>
          <FormNotice>{error}</FormNotice>
          <Reveal open={changed || patch.isPending}>
            {(changed || patch.isPending) && (
              <div>
                <Button type="submit" busy={patch.isPending && tf.admin.saving}>
                  <Save aria-hidden="true" />
                  {tf.admin.save}
                </Button>
              </div>
            )}
          </Reveal>
        </form>
        <Address
          label={tf.admin.callback}
          help={tf.admin.callbackHelp}
          value={forge.callbackUrl}
          none={tf.admin.noPublicUrl}
        />
      </div>
    </SettingLine>
  )
}

// The kinds of host an administrator can add; the server names no other.
const KINDS = [
  { type: 'gitlab', label: () => tf.admin.typeGitLab },
  { type: 'gitea', label: () => tf.admin.typeGitea },
] as const

// callback is the server's address a host's application sends people back to, {id} standing for the id ("" without a
// public address): the server makes it from the same path as its route, so the hint cannot drift from it.
export function AddForge({
  callback,
  type,
  onType,
  onDone,
}: {
  callback: string
  type: string
  onType: (type: string) => void
  onDone: () => void
}) {
  const create = useCreateAdminForge()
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
        onChange={(e) => onType(e.target.value)}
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
      <div className="flex items-center gap-1">
        <h4 className="min-w-0 text-sm font-medium">{tf.admin.addTitle}</h4>
        <HelpPopover>
          <p>{tf.admin.addHelp}</p>
        </HelpPopover>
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
        <Button type="submit" busy={create.isPending && tf.admin.saving}>
          <Save aria-hidden="true" />
          {tf.admin.save}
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
    <div data-testid="forge-cards">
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
    </div>
  )
}
