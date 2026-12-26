import { useState, type FormEvent } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { adminApi, useDeleteTenantMail, usePutTenantMail, useTenantMail, useTenantSettings } from '@/api/admin'
import { ApiError } from '@/api/client'
import { keys, useSession } from '@/api/hooks'
import type { TenantMail as TenantMailSettings, TenantMailPatch, TenantMailSecurity } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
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
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { absoluteTime } from '@/lib/time'
import { lang, t } from '@/i18n'
import { tm } from '@/i18n/mail'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { useScope } from './TenantScope'
import { RowActionsMenu } from './RowActionsMenu'
import { BlockError, BlockPart, Changed } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { UseSite } from './settings/UseSite'
import { ownTenantOf } from '@/lib/access'
import { SECTION_STACK } from '@/lib/density'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL } from '@/lib/listRow'

const to = tm.org
const OWN_SENDER = 'mail.ownSender'
const USE_SITE = 'mail.useSite'

const errorText = (e: unknown) => (e instanceof ApiError ? (to.errors[e.code] ?? e.message) : t.auth.failed)

// An organization's own mail server (3.6, docs/api.md "Mail: GET/PUT /api/admin/tenants/{tenant}/mail"), in its
// console: the tenant whose scope the console is in, or the administrator's own.
export function OrgMail() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="max-w-3xl">
      <TenantMail tenant={scope ?? own} />
    </div>
  )
}

// One component for the organization's console and the site's page of a tenant: whether the organization has the
// feature, its server, a test message, and the switch that lends it the site's mail while it has none.
export function TenantMail({ tenant }: { tenant: string }) {
  const settings = useTenantSettings(tenant)
  const off = settings.data?.settings.find((s) => s.key === OWN_SENDER)?.effective === false
  const useSite = settings.data?.settings.find((s) => s.key === USE_SITE)
  if (settings.isPending) return <SectionSkeleton />
  if (settings.isError)
    return <ErrorState error={settings.error} message={to.loadFailed} onRetry={() => void settings.refetch()} />
  return (
    <SettingsDraft key={tenant} className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`} slot="tenant-mail">
      {off ? (
        <SettingsSection title={to.title}>
          <p className="text-sm text-muted-foreground" data-slot="org-mail-off">
            {to.notAllowed}
          </p>
        </SettingsSection>
      ) : (
        <OwnServer tenant={tenant} />
      )}
      {useSite && (
        <UseSite
          tenant={tenant}
          setting={useSite}
          words={to.useSite}
          slot="org-mail-usesite"
          dependsOn={`org-mail:${tenant}`}
        />
      )}
    </SettingsDraft>
  )
}

function OwnServer({ tenant }: { tenant: string }) {
  const mail = useTenantMail(tenant)
  if (mail.isPending) return <SectionSkeleton />
  if (mail.isError)
    return (
      <ErrorState
        error={mail.error}
        message={t.fmt.labeled(to.loadFailed, mail.error.message)}
        onRetry={() => void mail.refetch()}
      />
    )
  return <OwnServerGuided tenant={tenant} data={mail.data} />
}

function OwnServerGuided({ tenant, data }: { tenant: string; data: TenantMailSettings }) {
  const mail = { data }
  const s = useServerForm(tenant, data)
  const g = tsg.mail
  const steps: GuideStepDef[] = [
    { id: 'smtp', title: g.smtp.title, outside: true, body: <p>{g.smtp.body}</p> },
    {
      id: 'fill',
      title: g.fill.title,
      outside: false,
      body: <p>{g.fill.body}</p>,
      children: <ServerForm tenant={tenant} mail={mail.data} s={s} />,
      ready: mail.data.host !== '',
      hint: g.fill.needed,
    },
    {
      id: 'test',
      title: g.test.title,
      outside: false,
      body: <p>{g.test.body}</p>,
      children: <TestMessage tenant={tenant} />,
    },
  ]
  return (
    <GuideSwitch
      initial={mail.data.host === '' ? 'guide' : 'form'}
      guide={<Guide title={g.title} intro={g.intro} steps={steps} />}
      form={
        <>
          <ServerForm tenant={tenant} mail={mail.data} s={s} />
          <TestMessage tenant={tenant} />
        </>
      }
    />
  )
}

// What the form holds; the port stays text, so that it can be half typed. The password is never read back: it is what is
// typed now, and "clear" asks to remove the stored one.
interface Values {
  enabled: boolean
  host: string
  port: string
  security: TenantMailSecurity
  username: string
  password: string
  clear: boolean
  from: string
  fromName: string
  replyTo: string
}
const valuesOf = (m: TenantMailSettings): Values => ({
  enabled: m.enabled,
  host: m.host,
  port: String(m.port),
  security: m.security,
  username: m.username,
  password: '',
  clear: false,
  from: m.from,
  fromName: m.fromName,
  replyTo: m.replyTo,
})

// The form's values and its place in the page's draft live above the guide, so that what is typed survives a step back,
// the next step and "Advanced".
function useServerForm(tenant: string, mail: TenantMailSettings) {
  const put = usePutTenantMail(tenant)
  const del = useDeleteTenantMail(tenant)
  const store = useSettingsDraft()?.store
  const form = useFormValues<Values>(valuesOf(mail))
  const part = `org-mail:${tenant}`

  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [part] : [],
    () => {
      const { enabled, host, port, security, username, password, clear, from, fromName, replyTo } = form.values
      const patch: TenantMailPatch = {
        enabled,
        host: host.trim(),
        port: Number(port),
        security,
        username: username.trim(),
        from: from.trim(),
        fromName: fromName.trim(),
        replyTo: replyTo.trim(),
      }
      if (clear) patch.password = ''
      else if (password) patch.password = password
      return async () => {
        store?.setMessage(part, null)
        try {
          await put.mutateAsync(patch)
          // The server's answer is the form now (the password was written, not kept).
          form.reset()
          return true
        } catch (err) {
          store?.setMessage(part, { tone: 'error', text: `${to.saveFailed}: ${errorText(err)}` })
          return false
        }
      }
    },
    form.reset,
  )
  return { form, saving, put, del, store, part }
}

type ServerState = ReturnType<typeof useServerForm>

function ServerForm({ tenant, mail, s }: { tenant: string; mail: TenantMailSettings; s: ServerState }) {
  const { form, saving, del, store, part } = s
  const { enabled, host, port, security, username, password, clear, from, fromName, replyTo } = form.values
  const set = form.set
  const changed = (k: keyof Values) => form.changed.includes(k)
  const [removing, setRemoving] = useState(false)
  // Removing the server is not a change of the form: it is asked twice (the menu, then the question) and done at once.
  const remove = () => {
    setRemoving(false)
    del.mutate(undefined, {
      onSuccess: () => {
        form.reset()
        store?.setMessage(part, null)
        toast.success(to.removed)
      },
      onError: (err) => store?.setMessage(part, { tone: 'error', text: `${to.saveFailed}: ${errorText(err)}` }),
    })
  }
  const st = mail.status
  return (
    <SettingsSection
      title={to.title}
      id={`org-mail-${tenant}`}
      actions={
        <RowActionsMenu
          label={to.menu}
          actions={[
            {
              label: to.remove,
              icon: <Trash2 aria-hidden="true" />,
              danger: true,
              disabled: del.isPending,
              onSelect: () => setRemoving(true),
            },
          ]}
        />
      }
    >
      <p className="text-sm text-muted-foreground">{to.help}</p>
      <BlockPart id={part}>
        <div className="grid gap-4" data-slot="org-mail-form">
          <Changed on={changed('enabled')}>
            <label className={`${CHECK_LABEL} gap-x-3 text-sm`}>
              <Switch
                disabled={saving}
                checked={enabled}
                onCheckedChange={(on) => set({ enabled: on })}
                aria-label={to.enabled}
                className="mt-0.5"
              />
              <span>
                {to.enabled}
                <span className="block text-xs text-muted-foreground">{to.enabledHelp}</span>
              </span>
            </label>
          </Changed>
          <div className="grid items-start gap-4 @xl:grid-cols-[1fr_8rem]">
            <Changed on={changed('host')}>
              <Field
                disabled={saving}
                label={to.host}
                value={host}
                onChange={(e) => set({ host: e.target.value })}
                autoCapitalize="none"
                spellCheck={false}
              />
            </Changed>
            <Changed on={changed('port')}>
              <Field
                disabled={saving}
                label={to.port}
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => set({ port: e.target.value })}
                help={to.portHelp}
              />
            </Changed>
          </div>
          <Changed on={changed('security')} className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor={`org-mail-security-${tenant}`}>
              {to.security}
            </label>
            <NativeSelect
              disabled={saving}
              id={`org-mail-security-${tenant}`}
              value={security}
              onChange={(e) => set({ security: e.target.value as TenantMailSecurity })}
            >
              {(['starttls', 'tls'] as const).map((k) => (
                <option key={k} value={k}>
                  {to.securityOptions[k]}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{to.securityHelp}</p>
          </Changed>
          <div className="grid items-start gap-4 @xl:grid-cols-2">
            <Changed on={changed('username')}>
              <Field
                disabled={saving}
                label={to.username}
                value={username}
                onChange={(e) => set({ username: e.target.value })}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </Changed>
            <Changed on={changed('password') || changed('clear')}>
              <Field
                disabled={saving}
                label={to.password}
                type="password"
                value={password}
                onChange={(e) => set({ password: e.target.value, clear: false })}
                autoComplete="new-password"
                placeholder={mail.hasPassword ? to.passwordSet : to.passwordNone}
                help={mail.hasPassword ? to.passwordSet : to.passwordNone}
              />
            </Changed>
          </div>
          {mail.hasPassword && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                disabled={saving}
                checked={clear}
                onChange={(e) => set(e.target.checked ? { clear: true, password: '' } : { clear: false })}
              />
              {to.passwordClear}
            </label>
          )}
          <div className="grid items-start gap-4 @xl:grid-cols-2">
            <Changed on={changed('from')}>
              <Field
                disabled={saving}
                label={to.from}
                type="email"
                value={from}
                onChange={(e) => set({ from: e.target.value })}
                autoCapitalize="none"
                help={to.fromHelp}
              />
            </Changed>
            <Changed on={changed('fromName')}>
              <Field
                disabled={saving}
                label={to.fromName}
                value={fromName}
                onChange={(e) => set({ fromName: e.target.value })}
                maxLength={60}
              />
            </Changed>
          </div>
          <Changed on={changed('replyTo')}>
            <Field
              disabled={saving}
              label={to.replyTo}
              type="email"
              value={replyTo}
              onChange={(e) => set({ replyTo: e.target.value })}
              autoCapitalize="none"
            />
          </Changed>
          <BlockError id={part} />
        </div>
      </BlockPart>
      <div className="grid gap-1 text-sm" data-slot="org-mail-status">
        <div>
          <span className="font-medium">{to.status}: </span>
          {st.checked === null
            ? to.statusNever
            : st.ok
              ? to.statusOk(absoluteTime(st.checked))
              : to.statusFailed(absoluteTime(st.checked), st.message)}
        </div>
        <div className="text-muted-foreground" data-slot="org-mail-sender">
          {to.sender[mail.sender] ?? ''}
        </div>
      </div>
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{to.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription>{to.removeBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{to.removeCancel}</AlertDialogCancel>
            <AlertDialogAction onClick={remove}>{to.removeConfirm}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

function TestMessage({ tenant }: { tenant: string }) {
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const [result, setResult] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setResult(null)
    try {
      const r = await adminApi.testTenantMail(tenant, address.trim(), lang)
      setResult(r.ok ? { tone: 'info', text: to.testOk } : { tone: 'error', text: to.testFailed(r.message ?? '') })
    } catch (err) {
      setResult({ tone: 'error', text: errorText(err) })
    }
    // The test changed the last result shown above.
    void qc.invalidateQueries({ queryKey: keys.tenantMail(tenant) })
    setBusy(false)
  }
  return (
    <SettingsSection title={to.test}>
      <p className="text-sm text-muted-foreground">{to.testHelp}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void send(e)} data-slot="org-mail-test">
        <div className="min-w-0 flex-1 basis-56">
          <Field
            label={to.testTo}
            type="email"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            required
          />
        </div>
        <Button type="submit" busy={busy && to.testSending} disabled={!address.trim()}>
          <Send aria-hidden="true" />
          {to.testSend}
        </Button>
      </form>
      <FormNotice tone={result?.tone}>{result?.text}</FormNotice>
    </SettingsSection>
  )
}
