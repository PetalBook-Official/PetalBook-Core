import { useMemo, useState, type ReactNode } from 'react'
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
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { BlockError, BlockPart } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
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
  partOf,
  type Draft,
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
      <SettingsForm settings={settings.data} />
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

// A row's control on a narrow screen fills the row.
const field = 'w-full min-w-0 @xl:w-56'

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
        for (const id of ['login', 'passkeys', 'captcha', 'lockout', 'limits', 'page'] as const)
          store?.setMessage(partId(id), null)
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
          store?.setMessage(partId(partOf(code, failedKey(e))), { tone: 'error', text: message })
          return false
        }
      }
    },
    () => {
      form.reset()
      setReplacing(false)
    },
  )
  // A field that differs from the server is marked like a row of settings.
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)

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
        <SettingsSection title={tsec.login.title} description={tsec.login.help} id="security-login">
          {err('login')}
          <SettingsRows>
            <SettingsRow
              title={tsec.login.mode}
              help={tsec.login.modes[draft.mode].help}
              controlId="security-mode"
              changed={differs(draft.mode, base.mode)}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-mode"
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
            </SettingsRow>
            <SettingsRow
              inline
              title={tsec.login.ssoOnly}
              help={tsec.login.ssoOnlyHelp}
              controlId="security-ssoonly"
              changed={differs(draft.ssoOnly, base.ssoOnly)}
            >
              <Switch
                disabled={saving}
                id="security-ssoonly"
                checked={draft.ssoOnly}
                onCheckedChange={(on) => set({ ssoOnly: on })}
              />
            </SettingsRow>
          </SettingsRows>
          <Reveal open={noProvider}>
            {noProvider && (
              <p
                role="status"
                className={`rounded-md border bg-muted/40 px-3 py-2 text-xs break-words text-muted-foreground ${CARD_EDGE}`}
                data-slot="no-provider"
              >
                {tsec.login.noProvider(tsec.login.modes[settings.login.effectiveMode].name)}
                {draft.ssoOnly ? ` ${tsec.login.ssoOnlyNotInEffect}` : ''}
              </p>
            )}
          </Reveal>
          <p className="text-xs text-muted-foreground">
            {settings.passwordAdmins > 0
              ? tsec.login.passwordAdmins(settings.passwordAdmins)
              : tsec.login.noPasswordAdmins}
          </p>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('passkeys')}>
        <SettingsSection title={tsec.passkeys.title} description={tsec.passkeys.help} id="security-passkeys">
          {err('passkeys')}
          {!settings.passkeys.available && (
            <p
              className={`rounded-md border bg-muted/40 px-3 py-2 text-xs break-words text-muted-foreground ${CARD_EDGE}`}
            >
              {tsec.passkeys.unavailable}
            </p>
          )}
          <SettingsRows>
            <SettingsRow
              inline
              title={tsec.passkeys.enabled}
              help={tsec.passkeys.enabledHelp}
              controlId="security-pk-enabled"
              changed={differs(draft.pkEnabled, base.pkEnabled)}
            >
              <Switch
                disabled={saving}
                id="security-pk-enabled"
                checked={draft.pkEnabled}
                onCheckedChange={(on) => set({ pkEnabled: on })}
              />
            </SettingsRow>
            <SettingsRow
              title={tsec.passkeys.requireRoles}
              controlId="security-pk-roles"
              changed={differs(draft.pkRoles, base.pkRoles)}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-pk-roles"
                  value={draft.pkRoles}
                  onChange={(e) => set({ pkRoles: e.target.value as RoleChoice })}
                >
                  <option value="none">{tsec.passkeys.roles.none}</option>
                  <option value="admins">{tsec.passkeys.roles.admins}</option>
                  <option value="everyone">{tsec.passkeys.roles.everyone}</option>
                </NativeSelect>
              </div>
            </SettingsRow>
          </SettingsRows>
          <p className="text-xs text-muted-foreground" data-slot="passkeys-required">
            {tsec.passkeys.required(settings.passkeys.required, settings.passkeys.requiredWithout)}
          </p>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('captcha')}>
        <SettingsSection title={tsec.captcha.title} description={tsec.captcha.help} id="security-captcha">
          {err('captcha')}
          <SettingsRows>
            <SettingsRow
              title={tsec.captcha.provider}
              controlId="security-captcha-provider"
              changed={differs(draft.provider, base.provider)}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-captcha-provider"
                  value={draft.provider}
                  onChange={(e) => {
                    setReplacing(false)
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
            </SettingsRow>
            {third && (
              <>
                <SettingsRow
                  title={tsec.captcha.siteKey}
                  help={tsec.captcha.siteKeyHelp}
                  controlId="security-sitekey"
                  changed={differs(draft.siteKey, base.siteKey)}
                  required
                >
                  <Input
                    disabled={saving}
                    id="security-sitekey"
                    aria-required="true"
                    className={`${field} break-all`}
                    value={draft.siteKey}
                    onChange={(e) => set({ siteKey: e.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </SettingsRow>
                <SettingsRow
                  title={tsec.captcha.secret}
                  help={tsec.captcha.secretHelp}
                  controlId="security-secret"
                  changed={draft.secret !== null}
                  required
                >
                  <div className={`${field} grid gap-2`}>
                    {secretStored && !replacing && draft.secret === null ? (
                      <>
                        <p className="text-sm" data-slot="secret-saved">
                          {tsec.captcha.secretSaved} ·{' '}
                          <button
                            type="button"
                            className="underline underline-offset-4"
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
                          className="underline underline-offset-4"
                          onClick={() => set({ secret: null })}
                        >
                          {tsec.discard}
                        </button>
                      </p>
                    ) : (
                      <Input
                        disabled={saving}
                        id="security-secret"
                        aria-required="true"
                        type="password"
                        autoComplete="new-password"
                        placeholder={secretStored ? tsec.captcha.secretNew : tsec.captcha.secretNone}
                        value={draft.secret ?? ''}
                        onChange={(e) => set({ secret: e.target.value === '' ? null : e.target.value })}
                      />
                    )}
                  </div>
                </SettingsRow>
              </>
            )}
          </SettingsRows>
          <div className="min-w-0 overflow-x-auto" data-slot="captcha-contexts">
            <h4 className="pb-1 text-xs font-medium text-muted-foreground">{tsec.captcha.contexts}</h4>
            <ul className="divide-y divide-border/60 rounded-lg border">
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
                        onCheckedChange={(on) => setContext(c, { on })}
                        aria-label={`${tsec.captcha.context[c]}: ${tsec.captcha.on}`}
                      />
                      {tsec.captcha.context[c]}
                    </label>
                    {/* A phone leaves out the fields of a place that asks nothing: they are not to be changed. */}
                    <NativeSelect
                      className="w-full @xl:w-44"
                      wrapperClassName={x.on ? CAPTCHA_PLACE_FIELD : 'phone:hidden'}
                      aria-label={`${tsec.captcha.context[c]}: ${tsec.captcha.when}`}
                      value={x.when}
                      disabled={!x.on || saving}
                      onChange={(e) => setContext(c, { when: e.target.value as CaptchaWhen })}
                    >
                      <option value="always">{tsec.captcha.whens.always}</option>
                      <option value="after_failures">{tsec.captcha.whens.after_failures}</option>
                    </NativeSelect>
                    {x.when === 'after_failures' ? (
                      <Input
                        className={`w-full @xl:w-24 ${x.on ? CAPTCHA_PLACE_FIELD : 'phone:hidden'}`}
                        type="number"
                        inputMode="numeric"
                        aria-label={`${tsec.captcha.context[c]}: ${tsec.captcha.failures}`}
                        disabled={!x.on || saving}
                        value={x.failures}
                        onChange={(e) => setContext(c, { failures: e.target.value })}
                      />
                    ) : (
                      <span className="hidden @xl:block @xl:w-24" />
                    )}
                  </li>
                )
              })}
            </ul>
            <p className="pt-1 text-xs text-muted-foreground">{tsec.captcha.failuresHelp}</p>
          </div>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('lockout')}>
        <SettingsSection title={tsec.lockout.title} description={tsec.lockout.help} id="security-lockout">
          {err('lockout')}
          <SettingsRows>
            <SettingsRow
              inline
              title={tsec.lockout.enabled}
              controlId="security-lock-enabled"
              changed={differs(draft.lockEnabled, base.lockEnabled)}
            >
              <Switch
                disabled={saving}
                id="security-lock-enabled"
                checked={draft.lockEnabled}
                onCheckedChange={(on) => set({ lockEnabled: on })}
              />
            </SettingsRow>
            <SettingsRow
              title={tsec.lockout.minutes}
              help={tsec.lockout.minutesHelp}
              controlId="security-lock-minutes"
              changed={differs(draft.lockMinutes, base.lockMinutes)}
            >
              {num(draft.lockMinutes, (v) => set({ lockMinutes: v }), 'security-lock-minutes', tsec.lockout.minutes)}
            </SettingsRow>
            <SettingsRow
              title={tsec.lockout.scope}
              controlId="security-lock-scope"
              changed={differs(draft.scope, base.scope)}
            >
              <div className={field}>
                <NativeSelect
                  disabled={saving}
                  id="security-lock-scope"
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
            </SettingsRow>
          </SettingsRows>
          <Reveal open={draft.scope === 'account'}>
            {draft.scope === 'account' && (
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
        <SettingsSection title={tsec.limits.title} description={tsec.limits.help} id="security-limits">
          {err('limits')}
          <SettingsRows>
            {LIMIT_FIELDS.map((f) => (
              <SettingsRow
                key={f}
                title={tsec.limits[f]}
                help={
                  f === 'sessionMaxDays'
                    ? tsec.limits.sessionMaxHelp
                    : f === 'perMinute'
                      ? tsec.limits.perMinuteHelp
                      : f === 'maxFailures'
                        ? tsec.limits.maxFailuresHelp
                        : f === 'maxAddressFailures'
                          ? tsec.limits.maxAddressFailuresHelp
                          : undefined
                }
                controlId={`security-limit-${f}`}
                changed={differs(draft.limits[f], base.limits[f])}
              >
                {num(
                  draft.limits[f],
                  (v) => set({ limits: { ...draft.limits, [f]: v } }),
                  `security-limit-${f}`,
                  tsec.limits[f],
                )}
              </SettingsRow>
            ))}
          </SettingsRows>
        </SettingsSection>
      </BlockPart>

      {err('page')}
    </div>
  )
}
