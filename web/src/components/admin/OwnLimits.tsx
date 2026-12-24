import { useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/api/client'
import { adminApi } from '@/api/admin'
import { keys } from '@/api/hooks'
import type { OwnQuota, User } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsRow } from '@/components/settings/SettingsParts'
import { BlockError, BlockPart } from './settings/Changed'
import { useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { bytesToGb, bytesToMb, countToText, gbToBytes, mbToBytes, parseCount } from '@/lib/usage'
import { tu } from '@/i18n/usage'
import { useInScope } from '@/lib/scopedClient'

// What a refusal of a person's limits means, in plain words.
export function ownLimitsError(e: unknown): string {
  if (!(e instanceof ApiError)) return tu.own.failed
  switch (e.code) {
    case 'forbidden':
      return tu.own.forbidden
    case 'setting_locked':
      return tu.own.locked
    case 'setting_restricted':
      return tu.own.restricted
    case 'invalid':
      return e.message || tu.own.invalid
    default:
      return e.message || tu.own.failed
  }
}

const FIELDS = ['spaces', 'bytes', 'pages', 'fileBytes'] as const
type Field = (typeof FIELDS)[number]
// No file may be larger than this, whoever writes it (docs/api.md, "The size of one file").
const MAX_FILE = 256 * 1024 ** 2
const PART = (f: Field) => `limits:${f}`

// The state of the limits form: what is typed in the three fields (text), which of them differ from the server's, and the
// request that sends the changed ones alone, so that a disk limit that is no whole number of GB keeps its exact bytes and a
// limit nobody touched stays as it is. `onSaved` is told what the server answered.
function useOwnLimits(userId: string, own: OwnQuota, onSaved?: (user: User) => void) {
  const qc = useQueryClient()
  const inScope = useInScope()
  // What the last save answered is shown until the server's own values come again (the refetch), so that the old value
  // does not show for a moment after a save.
  const [saved, setSaved] = useState<OwnQuota | null>(null)
  const ownKey = JSON.stringify(own)
  const [seen, setSeen] = useState(ownKey)
  if (seen !== ownKey) {
    setSeen(ownKey)
    setSaved(null)
  }
  const from = saved ?? own
  const form = useFormValues<Record<Field, string>>({
    spaces: countToText(from.spaces),
    bytes: bytesToGb(from.bytes),
    pages: countToText(from.pages),
    fileBytes: bytesToMb(from.fileBytes),
  })
  // The fields among `fields` whose text is no valid limit.
  const invalid = (values: Record<Field, string>, fields: readonly Field[]): Field[] => {
    const s = parseCount(values.spaces)
    const p = parseCount(values.pages)
    const file = mbToBytes(values.fileBytes)
    const bad: Record<Field, boolean> = {
      spaces: s === undefined || (s !== null && s > 10000),
      bytes: gbToBytes(values.bytes) === undefined,
      pages: p === undefined || (p !== null && p < 1),
      fileBytes: file === undefined || (file !== null && file > MAX_FILE),
    }
    return fields.filter((f) => bad[f])
  }
  // Sends what is typed in the fields `keys`; returns the words of a refusal, or null when it went through.
  const send = async (values: Record<Field, string>, fields: readonly Field[]): Promise<string | null> => {
    if (invalid(values, FIELDS).length > 0) return tu.own.invalid
    const s = parseCount(values.spaces)
    const b = gbToBytes(values.bytes)
    const p = parseCount(values.pages)
    const quota: Partial<OwnQuota> = {}
    if (fields.includes('spaces')) quota.spaces = s
    if (fields.includes('bytes')) quota.bytes = b
    if (fields.includes('pages')) quota.pages = p
    if (fields.includes('fileBytes')) quota.fileBytes = mbToBytes(values.fileBytes)
    try {
      const { user } = await inScope(() => adminApi.updateUser(userId, { quota }))
      setSaved(user.quota ?? { ...from, ...quota })
      form.drop(fields)
      void qc.invalidateQueries({ queryKey: keys.users })
      void qc.invalidateQueries({ queryKey: ['admin', 'usage'] })
      onSaved?.(user)
      return null
    } catch (err) {
      return ownLimitsError(err)
    }
  }
  return { form, send, invalid }
}

// A person's own limits: what overrides the tenant's and the site's for them alone. Empty follows them; for spaces, 0 is no limit.
// Alone (the limits dialog) it has a Save button; on a page with a draft (the person's page) its fields are rows of the
// page's settings and the page's one Save sends them.
export function OwnLimits({ userId, own, onSaved }: { userId: string; own: OwnQuota; onSaved?: (user: User) => void }) {
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const { form, send } = useOwnLimits(userId, own, onSaved)
  const { spaces, bytes, pages, fileBytes } = form.values

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setMessage(null)
    setBusy(true)
    const failed = await send(form.values, form.changed as Field[])
    setMessage(failed ? { tone: 'error', text: failed } : { tone: 'info', text: tu.own.saved })
    setBusy(false)
  }

  return (
    <form className="grid min-w-0 gap-3" onSubmit={(e) => void save(e)} noValidate data-slot="own-limits">
      <div className="grid gap-0.5">
        <h4 className="text-sm font-medium">{tu.own.title}</h4>
        <p className="text-xs break-words text-muted-foreground">{tu.own.help}</p>
      </div>
      <FormNotice tone={message?.tone}>{message?.text}</FormNotice>
      {/* Short numbers: two by two from 20rem, which the limits dialog (24rem) has on any screen but a phone. */}
      <div className="grid items-start min-w-0 grid-cols-1 gap-3 @xs:grid-cols-2">
        <Field
          label={tu.own.spaces}
          value={spaces}
          inputMode="numeric"
          placeholder={tu.own.follow}
          onChange={(e) => form.set({ spaces: e.target.value })}
        />
        <Field
          label={tu.own.bytesGb}
          value={bytes}
          inputMode="decimal"
          placeholder={tu.own.follow}
          onChange={(e) => form.set({ bytes: e.target.value })}
        />
        <Field
          label={tu.own.pages}
          value={pages}
          inputMode="numeric"
          placeholder={tu.own.follow}
          onChange={(e) => form.set({ pages: e.target.value })}
        />
        <Field
          label={tu.own.fileMb}
          value={fileBytes}
          inputMode="decimal"
          placeholder={tu.own.follow}
          onChange={(e) => form.set({ fileBytes: e.target.value })}
        />
      </div>
      <div>
        <Button type="submit" size="sm" disabled={busy}>
          <Save aria-hidden="true" />
          {busy ? tu.own.saving : tu.own.save}
        </Button>
      </div>
    </form>
  )
}

// The same limits as rows of a page's settings (inside its SettingsDraft): changed fields are marked and counted, and sent
// by the page's Save.
export function OwnLimitsRows({ userId, own }: { userId: string; own: OwnQuota }) {
  const draft = useSettingsDraft()
  const store = draft?.store
  const { form, send, invalid } = useOwnLimits(userId, own)
  const changed = FIELDS.filter((f) => form.changed.includes(f))
  const { saving } = useDraftBlock(
    changed.map(PART),
    () => {
      const values = form.values
      const keys = changed
      return async () => {
        for (const f of FIELDS) store?.setMessage(PART(f), null)
        // A text that is no limit is said under its own field, and nothing is sent.
        const bad = invalid(values, keys)
        if (bad.length > 0) {
          for (const f of bad) store?.setMessage(PART(f), { tone: 'error', text: tu.own.invalid })
          return false
        }
        const failed = await send(values, keys)
        if (failed) store?.setMessage(PART(keys[0]), { tone: 'error', text: failed })
        return failed === null
      }
    },
    form.reset,
  )
  const rows: [Field, string, string][] = [
    ['spaces', tu.own.spaces, tu.own.spacesHelp],
    ['bytes', tu.own.bytesGb, tu.own.bytesHelp],
    ['pages', tu.own.pages, tu.own.pagesHelp],
    ['fileBytes', tu.own.fileMb, tu.own.fileHelp],
  ]
  return (
    <div className="divide-y divide-border/60 px-4" data-slot="own-limits">
      {rows.map(([f, label, help]) => (
        <BlockPart key={f} id={PART(f)}>
          <SettingsRow title={label} help={help} controlId={`limit-${f}`} changed={form.changed.includes(f)}>
            <div className="grid gap-1">
              <Input
                id={`limit-${f}`}
                className="h-10 w-full sm:w-52 lg:h-8"
                value={form.values[f]}
                inputMode={f === 'bytes' || f === 'fileBytes' ? 'decimal' : 'numeric'}
                placeholder={tu.own.follow}
                disabled={saving}
                onChange={(e) => form.set({ [f]: e.target.value })}
              />
              <BlockError id={PART(f)} />
            </div>
          </SettingsRow>
        </BlockPart>
      ))}
    </div>
  )
}
