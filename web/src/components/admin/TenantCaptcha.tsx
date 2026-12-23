import { useState, type FormEvent } from 'react'
import { ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { adminApi, useDeleteTenantCaptcha, usePutTenantCaptcha, useTenantCaptcha, useTenantSettings } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { CaptchaProvider, TenantCaptcha as TenantCaptchaSettings, TenantCaptchaPatch } from '@/api/types'
import { CaptchaWidget } from '@/components/auth/Captcha'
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
import { t } from '@/i18n'
import { tm } from '@/i18n/mail'
import { useScope } from './TenantScope'
import { RowActionsMenu } from './RowActionsMenu'
import { BlockError, BlockPart, Changed } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { ownTenantOf } from '@/lib/access'
import { SECTION_STACK } from '@/lib/density'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL } from '@/lib/listRow'

const to = tm.orgCaptcha
const OWN_CAPTCHA = 'features.ownCaptcha'
const PROVIDERS: readonly CaptchaProvider[] = ['image', 'turnstile', 'recaptcha', 'hcaptcha']

const errorText = (e: unknown) => (e instanceof ApiError ? (to.errors[e.code] ?? e.message) : t.auth.failed)

// An organization's own captcha provider (3.6, docs/api.md "Captcha: GET/PUT /api/admin/tenants/{tenant}/captcha"),
// in its console: the tenant whose scope the console is in, or the administrator's own.
export function OrgCaptcha() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="max-w-3xl">
      <TenantCaptcha tenant={scope ?? own} />
    </div>
  )
}

// One component for the organization's console and the site's page of a tenant: whether the organization has the
// feature, its provider and keys, and a way to try them.
export function TenantCaptcha({ tenant }: { tenant: string }) {
  const settings = useTenantSettings(tenant)
  const off = settings.data?.settings.find((s) => s.key === OWN_CAPTCHA)?.effective === false
  if (settings.isPending) return <SectionSkeleton help />
  if (settings.isError)
    return <ErrorState error={settings.error} message={to.loadFailed} onRetry={() => void settings.refetch()} />
  return (
    <SettingsDraft key={tenant} className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`} slot="tenant-captcha">
      {off ? (
        <SettingsSection title={to.title}>
          <p className="text-sm text-muted-foreground" data-slot="org-captcha-off">
            {to.notAllowed}
          </p>
        </SettingsSection>
      ) : (
        <Own tenant={tenant} />
      )}
    </SettingsDraft>
  )
}

function Own({ tenant }: { tenant: string }) {
  const captcha = useTenantCaptcha(tenant)
  if (captcha.isPending) return <SectionSkeleton help />
  if (captcha.isError)
    return (
      <ErrorState
        error={captcha.error}
        message={t.fmt.labeled(to.loadFailed, captcha.error.message)}
        onRetry={() => void captcha.refetch()}
      />
    )
  return (
    <>
      <ProviderForm tenant={tenant} captcha={captcha.data} />
      <TryIt tenant={tenant} captcha={captcha.data} />
    </>
  )
}

// What the form holds. The secret is never read back: it is what is typed now, and "clear" asks to remove the stored one.
interface Values {
  enabled: boolean
  provider: CaptchaProvider
  siteKey: string
  secret: string
  clear: boolean
}
const valuesOf = (c: TenantCaptchaSettings): Values => ({
  enabled: c.enabled,
  provider: c.provider,
  siteKey: c.siteKey,
  secret: '',
  clear: false,
})

function ProviderForm({ tenant, captcha }: { tenant: string; captcha: TenantCaptchaSettings }) {
  const put = usePutTenantCaptcha(tenant)
  const del = useDeleteTenantCaptcha(tenant)
  const store = useSettingsDraft()?.store
  const form = useFormValues<Values>(valuesOf(captcha))
  const { enabled, provider, siteKey, secret, clear } = form.values
  const set = form.set
  const changed = (k: keyof Values) => form.changed.includes(k)
  const part = `org-captcha:${tenant}`
  const [removing, setRemoving] = useState(false)
  const third = provider !== 'image'
  // The keys belong to a provider: another one starts with none.
  const providerChanged = provider !== captcha.provider
  const hasSecret = captcha.hasSecret && !providerChanged

  const pick = (next: CaptchaProvider) =>
    set({ provider: next, siteKey: next === captcha.provider ? captcha.siteKey : '', secret: '', clear: false })

  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [part] : [],
    () => {
      const patch: TenantCaptchaPatch = { enabled, provider }
      if (third) patch.siteKey = siteKey.trim()
      if (third && clear) patch.secret = ''
      else if (third && secret) patch.secret = secret
      return async () => {
        store?.setMessage(part, null)
        try {
          await put.mutateAsync(patch)
          // The server's answer is the form now (the secret was written, not kept).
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
  // Removing the provider is not a change of the form: it is asked twice (the menu, then the question) and done at once.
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
  return (
    <SettingsSection
      title={to.title}
      id={`org-captcha-${tenant}`}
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
        <div className="grid gap-4" data-slot="org-captcha-form">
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
          <Changed on={changed('provider')} className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor={`org-captcha-provider-${tenant}`}>
              {to.provider}
            </label>
            <NativeSelect
              disabled={saving}
              id={`org-captcha-provider-${tenant}`}
              value={provider}
              onChange={(e) => pick(e.target.value as CaptchaProvider)}
            >
              {PROVIDERS.map((k) => (
                <option key={k} value={k}>
                  {to.providerOptions[k]}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{to.providerHelp}</p>
          </Changed>
          {third && (
            <>
              <Changed on={changed('siteKey')}>
                <Field
                  disabled={saving}
                  label={to.siteKey}
                  value={siteKey}
                  onChange={(e) => set({ siteKey: e.target.value })}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={255}
                  help={to.siteKeyHelp}
                />
              </Changed>
              <Changed on={changed('secret') || changed('clear')}>
                <Field
                  disabled={saving}
                  label={to.secret}
                  type="password"
                  value={secret}
                  onChange={(e) => set({ secret: e.target.value, clear: false })}
                  autoComplete="new-password"
                  placeholder={hasSecret ? to.secretSet : to.secretNone}
                  help={hasSecret ? to.secretSet : to.secretNone}
                />
              </Changed>
              {hasSecret && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    disabled={saving}
                    checked={clear}
                    onChange={(e) => set(e.target.checked ? { clear: true, secret: '' } : { clear: false })}
                  />
                  {to.secretClear}
                </label>
              )}
            </>
          )}
          <BlockError id={part} />
        </div>
      </BlockPart>
      <p className="text-sm text-muted-foreground" data-slot="org-captcha-state">
        {captcha.ready ? to.state.ready : to.state.notReady}
      </p>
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

// A token from the provider's own widget, checked with the saved secret. The provider's script runs on this page, so
// the host it reports is the server's public one, as it is on the forms.
function TryIt({ tenant, captcha }: { tenant: string; captcha: TenantCaptchaSettings }) {
  const [token, setToken] = useState('')
  const [resets, setResets] = useState(0)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const complete = captcha.siteKey !== '' && captcha.hasSecret
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !token) return
    setBusy(true)
    setResult(null)
    try {
      const r = await adminApi.testTenantCaptcha(tenant, token)
      setResult(r.ok ? { tone: 'info', text: to.testOk } : { tone: 'error', text: to.testFailed(r.message ?? '') })
    } catch (err) {
      setResult({ tone: 'error', text: errorText(err) })
    }
    // A token is good once: the widget starts over.
    setToken('')
    setResets((n) => n + 1)
    setBusy(false)
  }
  return (
    <SettingsSection title={to.test}>
      {captcha.provider === 'image' ? (
        <p className="text-sm text-muted-foreground" data-slot="org-captcha-test-note">
          {to.testImage}
        </p>
      ) : !complete ? (
        <p className="text-sm text-muted-foreground" data-slot="org-captcha-test-note">
          {to.testNeedsKeys}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{to.testHelp}</p>
          <form className="grid gap-3" onSubmit={(e) => void send(e)} data-slot="org-captcha-test">
            <CaptchaWidget
              key={`${captcha.provider}:${captcha.siteKey}`}
              provider={captcha.provider as Exclude<CaptchaProvider, 'image'>}
              siteKey={captcha.siteKey}
              resets={resets}
              onToken={setToken}
            />
            <div>
              <Button type="submit" disabled={busy || !token}>
                <ShieldCheck aria-hidden="true" />
                {busy ? to.testSending : to.testSend}
              </Button>
            </div>
          </form>
          <FormNotice tone={result?.tone}>{result?.text}</FormNotice>
        </>
      )}
    </SettingsSection>
  )
}
