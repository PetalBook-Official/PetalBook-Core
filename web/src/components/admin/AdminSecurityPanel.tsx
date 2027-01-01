import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { Eraser } from 'lucide-react'
import { failedKey, useSecuritySettings, useWriteSettings } from '@/api/admin'
import { ApiError } from '@/api/client'
import type {
  CaptchaContext,
  CaptchaProvider,
  CaptchaWhen,
  LockoutScope,
  LoginMode,
  SecuritySettings,
} from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { OpenRowsProvider, SettingLine } from './SettingsPanel'
import { BlockError, BlockPart } from './settings/Changed'
import { SettingsDraft, useBlockMessage, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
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
import { RequiredMark } from '@/components/ui/field-mark'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Reveal } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tsec } from '@/i18n/security'
import {
  buildSteps,
  CONTEXTS,
  draftOf,
  LIMIT_FIELDS,
  lineOf,
  partOf,
  type Draft,
  type LimitField,
  type Line,
  type Part,
  type RoleChoice,
} from './securityDraft'
import { CARD_EDGE, CAPTCHA_PLACE, CAPTCHA_PLACE_FIELD, CAPTCHA_PLACE_NAME, SECTION_STACK_Y } from '@/lib/density'

const MODES: readonly LoginMode[] = ['dual', 'sso_first', 'sso_redirect', 'local_only']
const CAPTCHAS: readonly CaptchaProvider[] = ['image', 'turnstile', 'recaptcha', 'hcaptcha']
const SCOPES: readonly LockoutScope[] = ['ip_account', 'ip', 'account']

// The sign-in page of the security section: sign-in, passkeys, captcha, lockout and limits. The providers and the audit
// log are pages of their own. The settings are one form that saves with the page's bar: only what changed is sent.
export function AdminSecurityPanel() {
  const settings = useSecuritySettings()
  if (settings.isPending) return <SectionSkeleton sections={4} />
  if (settings.isError)
    return (
      <ErrorState
        error={settings.error}
        message={t.fmt.labeled(tsec.loadFailed, settings.error.message)}
        onRetry={() => void settings.refetch()}
      />
    )
  return (
    <SettingsDraft className="min-w-0 space-y-10">
      <OpenRowsProvider single>
        <SettingsForm settings={settings.data} />
      </OpenRowsProvider>
    </SettingsDraft>
  )
}

// The part of the form each field of the draft belongs to: the page counts the parts that are changed.
const PART_OF_FIELD: Record<keyof Draft, Exclude<Part, 'page'>> = {
  mode: 'login',
  ssoOnly: 'login',
  pkEnabled: 'passkeys',
  pkRoles: 'passkeys',
  provider: 'captcha',
  siteKey: 'captcha',
  secret: 'captcha',
  contexts: 'captcha',
  lockEnabled: 'lockout',
  lockMinutes: 'lockout',
  scope: 'lockout',
  limits: 'limits',
}
const partId = (part: Part) => `security:${part}`
const lineId = (line: Line) => `security:${line}`
const PARTS = ['login', 'passkeys', 'captcha', 'lockout', 'limits', 'page'] as const
const LINES: readonly Line[] = [
  'mode',
  'ssoOnly',
  'pkEnabled',
  'pkRoles',
  'provider',
  'siteKey',
  'secret',
  'contexts',
  'lockEnabled',
  'lockMinutes',
  'scope',
  ...LIMIT_FIELDS,
]
// What a limit counts, and what is said of it under its line.
const LIMIT_UNIT: Record<LimitField, keyof typeof tsec.amount> = {
  perMinute: 'requests',
  maxFailures: 'failures',
  maxAddressFailures: 'failures',
  windowMinutes: 'minutes',
  sessionIdleDays: 'days',
  sessionMaxDays: 'days',
}
const LIMIT_HELP: Partial<Record<LimitField, string>> = {
  perMinute: tsec.limits.perMinuteHelp,
  maxFailures: tsec.limits.maxFailuresHelp,
  maxAddressFailures: tsec.limits.maxAddressFailuresHelp,
  sessionMaxDays: tsec.limits.sessionMaxHelp,
}
const amount = (unit: keyof typeof tsec.amount, v: string) => (v === '' ? tsec.notFilled : tsec.amount[unit](v))

// After a save that was refused, the place of the refusal is brought into view: a frame after the page's own move to the
// first part that is changed.
function bringIntoView(id: string) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-setting-id="${id}"]`)
        el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
        el?.focus({ preventScroll: true })
      }),
    ),
  )
}

// A line of this page: what it says after a save is kept by the page's draft under its id.
function SecurityLine({
  line,
  onUndo,
  ...row
}: Omit<ComponentProps<typeof SettingLine>, 'rowId' | 'settingKey' | 'message'> & { line: Line }) {
  const id = lineId(line)
  const [message, setMessage] = useBlockMessage(id)
  return (
    <SettingLine
      {...row}
      rowId={id}
      settingKey={id}
      message={message}
      onUndo={() => {
        setMessage(null)
        onUndo()
      }}
    />
  )
}

function Notices({ settings }: { settings: SecuritySettings }) {
  if (settings.notices.length === 0) return null
  return (
    <div
      role="status"
      data-slot="security-notices"
      className={`min-w-0 space-y-2 rounded-md border p-4 text-sm ${CARD_EDGE}`}
    >
      <h3 className="font-medium">{tsec.notices.title}</h3>
      <ul className="list-disc space-y-1 pl-5 break-words">
        {settings.notices.map((n, i) => (
          <li key={`${n.code}-${i}`}>
            {tsec.noticeFor(Object.hasOwn(tsec.notices, n.code) ? tsec.notices[n.code] : n.message, n.slug, n.field)}
          </li>
        ))}
      </ul>
    </div>
  )
}

// A line's control on a narrow screen fills the panel.
const field = 'w-full min-w-0 @xl:w-64'
// A warning that stands in its part without anything being opened.
const NOTE = `rounded-md border bg-muted/40 px-3 py-2 text-xs break-words text-muted-foreground ${CARD_EDGE}`

function SettingsForm({ settings }: { settings: SecuritySettings }) {
  const write = useWriteSettings()
  const store = useSettingsDraft()?.store
  const base = useMemo(() => draftOf(settings), [settings])
  const form = useFormValues<Draft>(base)
  const draft = form.values
  const [replacing, setReplacing] = useState(false)
  const [confirmScope, setConfirmScope] = useState(false)
  const set = (patch: Partial<Draft>) => form.set(patch)
  const setContext = (c: CaptchaContext, patch: Partial<Draft['contexts'][CaptchaContext]>) =>
    set({ contexts: { ...draft.contexts, [c]: { ...draft.contexts[c], ...patch } } })
  const third = draft.provider !== 'image'
  // A secret stored for another provider does not count: changing provider needs a new one.
  const secretStored = settings.captcha.hasSecret && draft.provider === settings.captcha.provider
  const noProvider = !settings.login.ssoAvailable

  // The parts with a change count as one each on the page's bar; Save writes what differs from the server, in the order
  // the server accepts (securityDraft), and the first refusal stops the rest and shows under its part. What was written
  // before it stays written: the page reads again and the form follows the server.
  const parts = [...new Set(form.changed.map((k) => PART_OF_FIELD[k]))]
  const { saving } = useDraftBlock(
    parts.map(partId),
    () => {
      const steps = buildSteps(settings, draft)
      return async () => {
        for (const part of PARTS) store?.setMessage(partId(part), null)
        for (const line of LINES) store?.setMessage(lineId(line), null)
        if (steps.length === 0) return true
        try {
          await write.mutateAsync(steps)
          // The form is what the server has now (what was typed may be shown another way: "05" is 5), and a secret is
          // never read back: the field is the stored one again.
          form.reset()
          setReplacing(false)
          return true
        } catch (e) {
          // The steps before the refused one were written: their parts are no longer changes, the others are kept as typed.
          const at = steps.findIndex((s) => 'key' in s && s.key === failedKey(e))
          const written = at < 0 ? [] : steps.slice(0, at)
          const partOfStep = (s: (typeof steps)[number]) => ('key' in s ? partOf('', s.key) : 'captcha')
          const pending = new Set(steps.slice(Math.max(at, 0)).map(partOfStep))
          const gone = new Set(written.map(partOfStep).filter((p) => !pending.has(p)))
          const fields = (Object.keys(PART_OF_FIELD) as (keyof Draft)[]).filter((k) => gone.has(PART_OF_FIELD[k]))
          // A secret that was sent is not pending, whatever else of its part was refused.
          if (written.some((s) => 'credentials' in s)) fields.push('secret')
          form.drop(fields)
          const code = e instanceof ApiError ? e.code : 'unknown'
          const known = Object.hasOwn(tsec.errors, code) ? tsec.errors[code] : undefined
          const message = known && code !== 'invalid' ? known : e instanceof ApiError ? e.message : tsec.errors.unknown
          // In the line it is about, where that line is on the page; else under its part.
          const line = lineOf(code, failedKey(e))
          const hidden =
            ((line === 'siteKey' || line === 'secret') && draft.provider === 'image') ||
            ((line === 'lockMinutes' || line === 'scope') && !draft.lockEnabled)
          const where = line && !hidden ? lineId(line) : partId(partOf(code, failedKey(e)))
          store?.setMessage(where, { tone: 'error', text: message })
          bringIntoView(where)
          return false
        }
      }
    },
    () => {
      form.reset()
      setReplacing(false)
    },
  )
  // While lockout is off its duration and scope are not there: what was typed in them goes, and what they said.
  const lockOff = !draft.lockEnabled
  const typedUnderLock = form.changed.includes('lockMinutes') || form.changed.includes('scope')
  useEffect(() => {
    if (!lockOff) return
    if (typedUnderLock) form.drop(['lockMinutes', 'scope'])
    store?.setMessage(lineId('lockMinutes'), null)
    store?.setMessage(lineId('scope'), null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockOff, typedUnderLock])

  // A field that differs from the server is marked like a row of settings, and undoes alone.
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)
  const line = (field: Exclude<keyof Draft, 'limits'>) => ({
    line: field,
    changed: differs(draft[field], base[field]),
    undoDisabled: saving,
    onUndo: () => form.drop([field]),
  })
  // A provider, its site key and its secret go back together once the provider is another one.
  const otherProvider = draft.provider !== base.provider
  const undoCaptcha = () => {
    form.drop(['provider', 'siteKey', 'secret'])
    setReplacing(false)
  }
  const contextsOn = CONTEXTS.filter((c) => draft.contexts[c].on).length

  const err = (part: Part): ReactNode => <BlockError id={partId(part)} />
  const num = (value: string, on: (v: string) => void, id: string, label: string) => (
    <Input
      disabled={saving}
      id={id}
      aria-label={label}
      className="w-full min-w-0 @xl:w-32"
      type="number"
      inputMode="numeric"
      value={value}
      onChange={(e) => on(e.target.value)}
    />
  )

  return (
    <div className={`min-w-0 ${SECTION_STACK_Y}`} data-slot="security-form">
      <Notices settings={settings} />

      <BlockPart id={partId('login')}>
        <SettingsSection title={tsec.login.title} help={tsec.login.help} id="security-login">
          {err('login')}
          <ul className="-mx-3">
            <SecurityLine
              {...line('mode')}
              name={tsec.login.mode}
              value={tsec.login.modes[draft.mode].name}
              help={tsec.login.modes[draft.mode].help}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-mode"
                  aria-label={tsec.login.mode}
                  value={draft.mode}
                  onChange={(e) => set({ mode: e.target.value as LoginMode })}
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {tsec.login.modes[m].name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </SecurityLine>
            <SecurityLine
              {...line('ssoOnly')}
              name={tsec.login.ssoOnly}
              help={tsec.login.ssoOnlyHelp}
              control={
                <Switch
                  disabled={saving}
                  id="security-ssoonly"
                  aria-label={tsec.login.ssoOnly}
                  checked={draft.ssoOnly}
                  onCheckedChange={(on) => set({ ssoOnly: on })}
                />
              }
            >
              {settings.passwordAdmins > 0 && (
                <p className="text-xs text-muted-foreground" data-slot="password-admins">
                  {tsec.login.passwordAdmins(settings.passwordAdmins)}
                </p>
              )}
            </SecurityLine>
          </ul>
          <Reveal open={noProvider}>
            {noProvider && (
              <p role="status" className={NOTE} data-slot="no-provider">
                {tsec.login.noProvider(tsec.login.modes[settings.login.effectiveMode].name)}
                {draft.ssoOnly ? ` ${tsec.login.ssoOnlyNotInEffect}` : ''}
              </p>
            )}
          </Reveal>
          {settings.passwordAdmins === 0 && (
            <p role="status" className={NOTE} data-slot="no-password-admin">
              {tsec.login.noPasswordAdmins}
            </p>
          )}
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('passkeys')}>
        <SettingsSection title={tsec.passkeys.title} help={tsec.passkeys.help} id="security-passkeys">
          {err('passkeys')}
          {!settings.passkeys.available && <p className={NOTE}>{tsec.passkeys.unavailable}</p>}
          <ul className="-mx-3">
            <SecurityLine
              {...line('pkEnabled')}
              name={tsec.passkeys.enabled}
              help={tsec.passkeys.enabledHelp}
              control={
                <Switch
                  disabled={saving}
                  id="security-pk-enabled"
                  aria-label={tsec.passkeys.enabled}
                  checked={draft.pkEnabled}
                  onCheckedChange={(on) => set({ pkEnabled: on })}
                />
              }
            />
            <SecurityLine
              {...line('pkRoles')}
              name={tsec.passkeys.requireRoles}
              value={tsec.passkeys.roles[draft.pkRoles]}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-pk-roles"
                  aria-label={tsec.passkeys.requireRoles}
                  value={draft.pkRoles}
                  onChange={(e) => set({ pkRoles: e.target.value as RoleChoice })}
                >
                  <option value="none">{tsec.passkeys.roles.none}</option>
                  <option value="admins">{tsec.passkeys.roles.admins}</option>
                  <option value="everyone">{tsec.passkeys.roles.everyone}</option>
                </NativeSelect>
              </div>
              <p className="text-xs text-muted-foreground" data-slot="passkeys-required">
                {tsec.passkeys.required(settings.passkeys.required, settings.passkeys.requiredWithout)}
              </p>
            </SecurityLine>
          </ul>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('captcha')}>
        <SettingsSection title={tsec.captcha.title} help={tsec.captcha.help} id="security-captcha">
          {err('captcha')}
          <ul className="-mx-3">
            <SecurityLine
              {...line('provider')}
              onUndo={undoCaptcha}
              name={tsec.captcha.provider}
              value={third ? tsec.captcha.providers[draft.provider] : tsec.captcha.imageShort}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-captcha-provider"
                  aria-label={tsec.captcha.provider}
                  value={draft.provider}
                  onChange={(e) => {
                    setReplacing(false)
                    store?.setMessage(lineId('siteKey'), null)
                    store?.setMessage(lineId('secret'), null)
                    const provider = e.target.value as CaptchaProvider
                    // A site key belongs to its provider: another one starts empty, the stored one gets its key back.
                    set({
                      provider,
                      secret: null,
                      siteKey: provider === settings.captcha.provider ? settings.captcha.siteKey : '',
                    })
                  }}
                >
                  {CAPTCHAS.map((p) => (
                    <option key={p} value={p}>
                      {tsec.captcha.providers[p]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </SecurityLine>
            <li>
              <Reveal open={third}>
                {third && (
                  <ul>
                    <SecurityLine
                      {...line('siteKey')}
                      {...(otherProvider ? { onUndo: undoCaptcha } : {})}
                      name={tsec.captcha.siteKey}
                      marks={<RequiredMark />}
                      value={draft.siteKey || tsec.notFilled}
                      help={tsec.captcha.siteKeyHelp}
                    >
                      <Input
                        disabled={saving}
                        id="security-sitekey"
                        aria-label={tsec.captcha.siteKey}
                        aria-required="true"
                        className={`${field} break-all`}
                        value={draft.siteKey}
                        onChange={(e) => set({ siteKey: e.target.value })}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </SecurityLine>
                    <SecurityLine
                      {...line('secret')}
                      changed={draft.secret !== null}
                      onUndo={
                        otherProvider
                          ? undoCaptcha
                          : () => {
                              form.drop(['secret'])
                              setReplacing(false)
                            }
                      }
                      name={tsec.captcha.secret}
                      marks={<RequiredMark />}
                      value={
                        draft.secret === null
                          ? secretStored
                            ? tsec.captcha.secretSaved
                            : tsec.notFilled
                          : draft.secret === ''
                            ? tsec.captcha.secretClearing
                            : tsec.captcha.secretEntered
                      }
                      help={tsec.captcha.secretHelp}
                    >
                      <div className={`${field} grid gap-2`}>
                        {secretStored && !replacing && draft.secret === null ? (
                          <>
                            <p className="text-sm" data-slot="secret-saved">
                              {tsec.captcha.secretSaved} ·{' '}
                              <button
                                type="button"
                                className="touch-hit underline underline-offset-4"
                                onClick={() => setReplacing(true)}
                              >
                                {tsec.captcha.replace}
                              </button>
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={saving}
                              onClick={() => set({ secret: '' })}
                            >
                              <Eraser aria-hidden="true" />
                              {tsec.captcha.clear}
                            </Button>
                          </>
                        ) : draft.secret === '' && !replacing ? (
                          <p className="text-sm text-muted-foreground">
                            {tsec.providers.secretWillClear} ·{' '}
                            <button
                              type="button"
                              className="touch-hit underline underline-offset-4"
                              onClick={() => set({ secret: null })}
                            >
                              {tsec.discard}
                            </button>
                          </p>
                        ) : (
                          <Input
                            disabled={saving}
                            id="security-secret"
                            aria-label={tsec.captcha.secret}
                            aria-required="true"
                            type="password"
                            autoComplete="new-password"
                            placeholder={secretStored ? tsec.captcha.secretNew : tsec.captcha.secretNone}
                            value={draft.secret ?? ''}
                            onChange={(e) => set({ secret: e.target.value === '' ? null : e.target.value })}
                          />
                        )}
                      </div>
                    </SecurityLine>
                  </ul>
                )}
              </Reveal>
            </li>
            <SecurityLine
              {...line('contexts')}
              name={tsec.captcha.contexts}
              value={contextsOn > 0 ? tsec.captcha.contextsOn(contextsOn) : tsec.captcha.contextsOff}
            >
              <ul className="rounded-lg border" data-slot="captcha-contexts">
                {CONTEXTS.map((c) => {
                  const x = draft.contexts[c]
                  return (
                    <li
                      key={c}
                      className={`grid grid-cols-1 gap-3 px-3 py-3 @xl:grid-cols-[minmax(0,1fr)_auto_auto] @xl:items-center ${CAPTCHA_PLACE} ${CARD_EDGE}`}
                      data-context={c}
                    >
                      <label className={`flex items-center gap-2 text-sm font-medium ${CAPTCHA_PLACE_NAME}`}>
                        <Switch
                          disabled={saving}
                          checked={x.on}
                          // One turned off has the server's time and count again: nothing typed in it stays unseen.
                          onCheckedChange={(on) => setContext(c, on ? { on } : { ...base.contexts[c], on })}
                          aria-label={`${tsec.captcha.context[c]}: ${tsec.captcha.on}`}
                        />
                        {tsec.captcha.context[c]}
                      </label>
                      {x.on && (
                        <>
                          <NativeSelect
                            className="w-full @xl:w-44"
                            wrapperClassName={CAPTCHA_PLACE_FIELD}
                            aria-label={`${tsec.captcha.context[c]}: ${tsec.captcha.when}`}
                            value={x.when}
                            disabled={saving}
                            onChange={(e) => setContext(c, { when: e.target.value as CaptchaWhen })}
                          >
                            <option value="always">{tsec.captcha.whens.always}</option>
                            <option value="after_failures">{tsec.captcha.whens.after_failures}</option>
                          </NativeSelect>
                          {x.when === 'after_failures' ? (
                            <Input
                              className={`w-full @xl:w-24 ${CAPTCHA_PLACE_FIELD}`}
                              type="number"
                              inputMode="numeric"
                              aria-label={`${tsec.captcha.context[c]}: ${tsec.captcha.failures}`}
                              disabled={saving}
                              value={x.failures}
                              onChange={(e) => setContext(c, { failures: e.target.value })}
                            />
                          ) : (
                            <span className="hidden @xl:block @xl:w-24" />
                          )}
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
              <p className="text-xs text-muted-foreground">{tsec.captcha.failuresHelp}</p>
            </SecurityLine>
          </ul>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('lockout')}>
        <SettingsSection title={tsec.lockout.title} help={tsec.lockout.help} id="security-lockout">
          {err('lockout')}
          <ul className="-mx-3">
            <SecurityLine
              {...line('lockEnabled')}
              name={tsec.lockout.enabled}
              control={
                <Switch
                  disabled={saving}
                  id="security-lock-enabled"
                  aria-label={tsec.lockout.enabled}
                  checked={draft.lockEnabled}
                  onCheckedChange={(on) => set({ lockEnabled: on })}
                />
              }
            />
            <li>
              <Reveal open={draft.lockEnabled}>
                {draft.lockEnabled && (
                  <ul>
                    <SecurityLine
                      {...line('lockMinutes')}
                      name={tsec.lockout.minutes}
                      value={amount('minutes', draft.lockMinutes)}
                      help={tsec.lockout.minutesHelp}
                    >
                      {num(
                        draft.lockMinutes,
                        (v) => set({ lockMinutes: v }),
                        'security-lock-minutes',
                        tsec.lockout.minutes,
                      )}
                    </SecurityLine>
                    <SecurityLine
                      {...line('scope')}
                      name={tsec.lockout.scope}
                      value={tsec.lockout.scopeShort[draft.scope]}
                    >
                      <div className={field}>
                        <NativeSelect
                          disabled={saving}
                          id="security-lock-scope"
                          aria-label={tsec.lockout.scope}
                          value={draft.scope}
                          onChange={(e) => {
                            // The one choice that lets someone else keep a person out asks first.
                            if (e.target.value === 'account' && draft.scope !== 'account') setConfirmScope(true)
                            else set({ scope: e.target.value as LockoutScope })
                          }}
                        >
                          {SCOPES.map((s) => (
                            <option key={s} value={s}>
                              {tsec.lockout.scopes[s]}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    </SecurityLine>
                  </ul>
                )}
              </Reveal>
            </li>
          </ul>
          <Reveal open={draft.lockEnabled && draft.scope === 'account'}>
            {draft.lockEnabled && draft.scope === 'account' && (
              <p
                role="alert"
                className={`rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs break-words text-destructive ${CARD_EDGE}`}
                data-slot="scope-warning"
              >
                {tsec.lockout.accountWarning}
              </p>
            )}
          </Reveal>
          <AlertDialog open={confirmScope} onOpenChange={setConfirmScope}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tsec.lockout.confirmTitle}</AlertDialogTitle>
                <AlertDialogDescription>{tsec.lockout.confirmHelp}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tsec.lockout.cancel}</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => {
                    set({ scope: 'account' })
                    setConfirmScope(false)
                  }}
                >
                  {tsec.lockout.confirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('limits')}>
        <SettingsSection title={tsec.limits.title} help={tsec.limits.help} id="security-limits">
          {err('limits')}
          <ul className="-mx-3">
            {LIMIT_FIELDS.map((f) => (
              <SecurityLine
                key={f}
                line={f}
                changed={differs(draft.limits[f], base.limits[f])}
                undoDisabled={saving}
                onUndo={() => set({ limits: { ...draft.limits, [f]: base.limits[f] } })}
                name={tsec.limits[f]}
                value={amount(LIMIT_UNIT[f], draft.limits[f])}
                help={LIMIT_HELP[f]}
              >
                {num(
                  draft.limits[f],
                  (v) => set({ limits: { ...draft.limits, [f]: v } }),
                  `security-limit-${f}`,
                  tsec.limits[f],
                )}
              </SecurityLine>
            ))}
          </ul>
        </SettingsSection>
      </BlockPart>

      {err('page')}
    </div>
  )
}
