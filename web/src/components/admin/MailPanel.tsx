import { useState, type FormEvent } from 'react'
import { Send } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { adminApi, useMail, usePutMail } from '@/api/admin'
import { keys } from '@/api/hooks'
import { ApiError } from '@/api/client'
import type { MailPatch, MailSecurity, MailSettings } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { StepsCardSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { absoluteTime } from '@/lib/time'
import { lang, t } from '@/i18n'
import { tm } from '@/i18n/mail'
import { tsg } from '@/i18n/setup'
import { Guide, GuideSwitch, type GuideStepDef } from '@/components/guide/Guide'
import { BlockError, BlockPart, Changed } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { SECTION_STACK } from '@/lib/density'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL } from '@/lib/listRow'

// The server's outgoing mail (docs/api.md, "Mail"): the SMTP settings (saved with the page's bar), the state of the queue,
// and a test message to an address typed here (an action, with a button of its own, not part of Save). Nothing is sent
// until mail is enabled.
export function MailPanel() {
  const mail = useMail()
  if (mail.isPending) return <StepsCardSkeleton />
  if (mail.isError)
    return (
      <ErrorState
        error={mail.error}
        message={t.fmt.labeled(tm.admin.loadFailed, mail.error.message)}
        onRetry={() => void mail.refetch()}
      />
    )
  return (
    <SettingsDraft className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`}>
      <MailGuided mail={mail.data} />
    </SettingsDraft>
  )
}

function MailGuided({ mail: data }: { mail: MailSettings }) {
  const mail = { data }
  const s = useMailForm(data)
  const g = tsg.mail
  const steps: GuideStepDef[] = [
    { id: 'smtp', title: g.smtp.title, outside: true, body: <p>{g.smtp.body}</p> },
    {
      id: 'fill',
      title: g.fill.title,
      outside: false,
      body: <p>{g.fill.body}</p>,
      children: <MailForm mail={mail.data} s={s} />,
      ready: mail.data.host !== '',
      hint: g.fill.needed,
    },
    { id: 'test', title: g.test.title, outside: false, body: <p>{g.test.body}</p>, children: <TestMessage /> },
  ]
  return (
    <div className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`}>
      <GuideSwitch
        initial={mail.data.host === '' ? 'guide' : 'form'}
        guide={<Guide title={g.title} intro={g.intro} steps={steps} />}
        form={
          <>
            <MailForm mail={mail.data} s={s} />
            <TestMessage />
          </>
        }
      />
    </div>
  )
}

const errorText = (e: unknown) => (e instanceof ApiError ? (tm.admin.errors[e.code] ?? e.message) : t.auth.failed)

// What the form holds; the port stays text, so that it can be half typed. The password is never read back: it is what is
// typed now, and "clear" asks to remove the stored one.
interface Values {
  enabled: boolean
  host: string
  port: string
  security: MailSecurity
  username: string
  password: string
  clear: boolean
  from: string
  fromName: string
  replyTo: string
}
const valuesOf = (m: MailSettings): Values => ({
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
const PART = 'mail:form'

// The form's values and its place in the page's draft live above the guide, so that what is typed survives a step back,
// the next step and "Advanced".
function useMailForm(mail: MailSettings) {
  const put = usePutMail()
  const store = useSettingsDraft()?.store
  const form = useFormValues<Values>(valuesOf(mail))

  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [PART] : [],
    () => {
      const { enabled, host, port, security, username, password, clear, from, fromName, replyTo } = form.values
      const patch: MailPatch = {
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
        store?.setMessage(PART, null)
        try {
          await put.mutateAsync(patch)
          // The server's answer is the form now (the password was written, not kept).
          form.reset()
          return true
        } catch (err) {
          store?.setMessage(PART, { tone: 'error', text: `${tm.admin.saveFailed}: ${errorText(err)}` })
          return false
        }
      }
    },
    form.reset,
  )
  return { form, saving }
}

type MailState = ReturnType<typeof useMailForm>

function MailForm({ mail, s }: { mail: MailSettings; s: MailState }) {
  const { form, saving } = s
  const { enabled, host, port, security, username, password, clear, from, fromName, replyTo } = form.values
  const set = form.set
  const changed = (k: keyof Values) => form.changed.includes(k)
  const st = mail.status
  return (
    <SettingsSection title={tm.admin.title}>
      <p className="text-sm text-muted-foreground">{tm.admin.help}</p>
      <BlockPart id={PART}>
        <div className="grid gap-4" data-slot="mail-form">
          <Changed on={changed('enabled')}>
            <label className={`${CHECK_LABEL} gap-x-3 text-sm`}>
              <Switch
                disabled={saving}
                checked={enabled}
                onCheckedChange={(on) => set({ enabled: on })}
                aria-label={tm.admin.enabled}
                className="mt-0.5"
              />
              <span>
                {tm.admin.enabled}
                <span className="block text-xs text-muted-foreground">{tm.admin.enabledHelp}</span>
              </span>
            </label>
          </Changed>
          <div className="grid items-start gap-4 @xl:grid-cols-[1fr_8rem]">
            <Changed on={changed('host')}>
              <Field
                disabled={saving}
                label={tm.admin.host}
                value={host}
                onChange={(e) => set({ host: e.target.value })}
                autoCapitalize="none"
                spellCheck={false}
              />
            </Changed>
            <Changed on={changed('port')}>
              <Field
                disabled={saving}
                label={tm.admin.port}
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => set({ port: e.target.value })}
              />
            </Changed>
          </div>
          <Changed on={changed('security')} className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="mail-security">
              {tm.admin.security}
            </label>
            <NativeSelect
              disabled={saving}
              id="mail-security"
              value={security}
              onChange={(e) => set({ security: e.target.value as MailSecurity })}
            >
              {(['starttls', 'tls', 'none'] as const).map((k) => (
                <option key={k} value={k}>
                  {tm.admin.securityOptions[k]}
                </option>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">{tm.admin.securityHelp}</p>
          </Changed>
          <div className="grid items-start gap-4 @xl:grid-cols-2">
            <Changed on={changed('username')}>
              <Field
                disabled={saving}
                label={tm.admin.username}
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
                label={tm.admin.password}
                type="password"
                value={password}
                onChange={(e) => set({ password: e.target.value, clear: false })}
                autoComplete="new-password"
                placeholder={mail.hasPassword ? tm.admin.passwordSet : tm.admin.passwordNone}
                help={mail.hasPassword ? undefined : tm.admin.passwordNone}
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
              {tm.admin.passwordClear}
            </label>
          )}
          <div className="grid items-start gap-4 @xl:grid-cols-2">
            <Changed on={changed('from')}>
              <Field
                disabled={saving}
                label={tm.admin.from}
                type="email"
                value={from}
                onChange={(e) => set({ from: e.target.value })}
                autoCapitalize="none"
              />
            </Changed>
            <Changed on={changed('fromName')}>
              <Field
                disabled={saving}
                label={tm.admin.fromName}
                value={fromName}
                onChange={(e) => set({ fromName: e.target.value })}
                maxLength={60}
              />
            </Changed>
          </div>
          <Changed on={changed('replyTo')}>
            <Field
              disabled={saving}
              label={tm.admin.replyTo}
              type="email"
              value={replyTo}
              onChange={(e) => set({ replyTo: e.target.value })}
              autoCapitalize="none"
            />
          </Changed>
          <BlockError id={PART} />
        </div>
      </BlockPart>
      <div className="grid gap-1 text-sm" data-slot="mail-status">
        <div>
          <span className="font-medium">{tm.admin.status}: </span>
          {st.checked === null
            ? tm.admin.statusNever
            : st.ok
              ? tm.admin.statusOk(absoluteTime(st.checked))
              : tm.admin.statusFailed(absoluteTime(st.checked), st.message)}
        </div>
        <div className="text-muted-foreground">
          {tm.admin.queue(mail.queue.waiting, mail.queue.sentLastHour, mail.queue.failedLastHour)}
        </div>
        <div className="text-xs text-muted-foreground">{tm.admin.queueHelp}</div>
      </div>
    </SettingsSection>
  )
}

function TestMessage() {
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const [result, setResult] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setResult(null)
    try {
      const r = await adminApi.testMail(to.trim(), lang)
      setResult(
        r.ok ? { tone: 'info', text: tm.admin.testOk } : { tone: 'error', text: tm.admin.testFailed(r.message ?? '') },
      )
    } catch (err) {
      setResult({ tone: 'error', text: errorText(err) })
    }
    // The test changed the last result shown above.
    void qc.invalidateQueries({ queryKey: keys.adminMail })
    setBusy(false)
  }
  return (
    <SettingsSection title={tm.admin.test}>
      <p className="text-sm text-muted-foreground">{tm.admin.testHelp}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void send(e)}>
        <div className="min-w-0 flex-1 basis-56">
          <Field
            label={tm.admin.testTo}
            type="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            required
          />
        </div>
        <Button type="submit" busy={busy && tm.admin.testSending} disabled={!to.trim()}>
          <Send aria-hidden="true" />
          {tm.admin.testSend}
        </Button>
      </form>
      <FormNotice tone={result?.tone}>{result?.text}</FormNotice>
    </SettingsSection>
  )
}
