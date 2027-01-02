import { useMemo, useState, type ComponentProps } from 'react'
import { Eraser } from 'lucide-react'
import { failedKey, useSecuritySettings, useWriteSettings } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { CaptchaProvider, SecuritySettings } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { OpenRowsProvider, SettingLine } from './SettingsPanel'
import { BlockError } from './settings/Changed'
import { SettingsDraft, useBlockMessage, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { Button } from '@/components/ui/button'
import { RequiredMark } from '@/components/ui/field-mark'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Reveal } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tsec } from '@/i18n/security'
import { buildSteps, draftOf, lineOf, type Draft, type Line } from './securityDraft'

const CAPTCHAS: readonly CaptchaProvider[] = ['image', 'turnstile', 'recaptcha', 'hcaptcha']

// The captcha service of the site: which one the forms use, and its keys. What asks for a captcha is a setting.
export function AdminSecurityPanel() {
  const settings = useSecuritySettings()
  if (settings.isPending) return <SectionSkeleton sections={1} />
  if (settings.isError)
    return (
      <ErrorState
        error={settings.error}
        message={t.fmt.labeled(tsec.loadFailed, settings.error.message)}
        onRetry={() => void settings.refetch()}
      />
    )
  return (
    <SettingsDraft className="min-w-0">
      <OpenRowsProvider single>
        <CaptchaForm settings={settings.data} />
      </OpenRowsProvider>
    </SettingsDraft>
  )
}

const LINES: readonly Line[] = ['provider', 'siteKey', 'secret']
const lineId = (line: Line) => `security:${line}`
const FORM = 'security:captcha'

// After a save that was refused, the place of the refusal is brought into view: a frame after the page's own move.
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

// A line's control on a narrow screen fills the panel.
const field = 'w-full min-w-0 @xl:w-64'

function CaptchaForm({ settings }: { settings: SecuritySettings }) {
  const write = useWriteSettings()
  const store = useSettingsDraft()?.store
  const base = useMemo(() => draftOf(settings), [settings])
  const form = useFormValues<Draft>(base)
  const draft = form.values
  const [replacing, setReplacing] = useState(false)
  const set = (patch: Partial<Draft>) => form.set(patch)
  const third = draft.provider !== 'image'
  // A secret stored for another provider does not count: changing provider needs a new one.
  const secretStored = settings.captcha.hasSecret && draft.provider === settings.captcha.provider
  // The form counts as one change on the page's bar; the first refusal stops the rest. What was written before it stays
  // written: the page reads again and the form follows the server.
  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [FORM] : [],
    () => {
      const steps = buildSteps(settings, draft)
      return async () => {
        store?.setMessage(FORM, null)
        for (const l of LINES) store?.setMessage(lineId(l), null)
        if (steps.length === 0) return true
        try {
          await write.mutateAsync(steps)
          // A secret is never read back: the field is the stored one again.
          form.reset()
          setReplacing(false)
          return true
        } catch (e) {
          const at = steps.findIndex((s) => 'key' in s && s.key === failedKey(e))
          // A secret that was sent is not pending.
          if (at >= 0 && steps.slice(0, at).some((s) => 'credentials' in s)) form.drop(['secret'])
          const code = e instanceof ApiError ? e.code : 'unknown'
          const known = Object.hasOwn(tsec.errors, code) ? tsec.errors[code] : undefined
          const message = known && code !== 'invalid' ? known : e instanceof ApiError ? e.message : tsec.errors.unknown
          const line = lineOf(code, failedKey(e))
          const hidden = (line === 'siteKey' || line === 'secret') && draft.provider === 'image'
          const where = line && !hidden ? lineId(line) : FORM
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
  const differs = (k: Line) => JSON.stringify(draft[k]) !== JSON.stringify(base[k])
  const line = (k: Line) => ({ line: k, changed: differs(k), undoDisabled: saving, onUndo: () => form.drop([k]) })
  // A provider, its site key and its secret go back together once the provider is another one.
  const otherProvider = draft.provider !== base.provider
  const undoCaptcha = () => {
    form.drop(['provider', 'siteKey', 'secret'])
    setReplacing(false)
  }

  return (
    <div className="min-w-0" data-slot="security-form" data-edits="captcha.provider">
      <SettingsSection title={tsec.captcha.title} help={tsec.captcha.help} id="security-captcha">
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
        </ul>
      </SettingsSection>
      <BlockError id={FORM} />
    </div>
  )
}
