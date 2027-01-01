import { useSaveAdminStorage, useSiteSettings, useStoragePolicy, useStoragePreview } from '@/api/admin'
import { asksForRepositories, K } from '@/api/settingsFold'
import { useConnections } from '@/api/hooks'
import { ApiError } from '@/api/client'
import { useSiteBucket } from '@/api/siteBucket'
import type { AdminStorage, OwnLevel, PutAdminStorage, StoragePreviewParams } from '@/api/types'
import { ErrorState } from '@/components/common'
import { useState } from 'react'
import { ParagraphSkeleton, SectionSkeleton, StackSkeleton } from '@/components/skeletons'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Reveal } from '@/components/ui/motion'
import { absoluteTime } from '@/lib/time'
import { OpenRowsProvider, SiteRow } from './SettingsPanel'
import { LevelChoice, PreviewBox } from './StorageLevels'
import { BlockError, BlockPart, ChangedMark } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { t } from '@/i18n'
import { tor } from '@/i18n/ownRepo'
import { ts } from '@/i18n/storage'
import { SECTION_STACK } from '@/lib/density'

const MIB = 1024 ** 2

// The site's storage policy (docs/api.md, "Server storage"): how far repositories
// of people's own are asked for, the hosts they may be on, the limit on spaces that have none,
// and how much disk the server may use and what it reclaims is the budget part
// (StorageBudget). It is the "rules" tab of the storage section.
export function StorageRules() {
  const storage = useStoragePolicy()
  return (
    <SettingsDraft className={`grid ${SECTION_STACK}`}>
      {storage.isPending ? (
        <StackSkeleton>
          <ParagraphSkeleton lines={1} />
          <SectionSkeleton rows={4} />
        </StackSkeleton>
      ) : storage.isError ? (
        <ErrorState
          error={storage.error}
          message={t.fmt.labeled(ts.admin.loadFailed, storage.error.message)}
          onRetry={() => void storage.refetch()}
        />
      ) : (
        <StorageForm data={storage.data} />
      )}
    </SettingsDraft>
  )
}

// What is typed in the form; numbers stay text, so a field can be half typed.
interface Values {
  require: string
  scope: OwnLevel
  grace: string
  separate: boolean
  assetsScope: OwnLevel
  assetsGrace: string
  hosts: string
  maxMiB: string
}
// A number field's text, and back: empty means "none" where a setting may be null.
const text = (n: number | null, unit: number) => (n === null ? '' : String(n / unit))
function parse(v: string, unit: number, min: number, nullable: boolean): number | null | undefined {
  const s = v.trim()
  if (s === '') return nullable ? null : undefined
  if (!/^\d+$/.test(s)) return undefined
  const n = Number(s) * unit
  return n >= min ? n : undefined
}

function explain(e: unknown): string {
  if (!(e instanceof ApiError)) return ts.admin.errors.failed
  const known = ts.admin.errors.codes as Record<string, string>
  return Object.hasOwn(known, e.code) ? known[e.code] : e.message || ts.admin.errors.failed
}

// Whether spaces on their own storage are exempt from the site's rule for where attachments go: a layered setting
// like any other, so it keeps its own value and rule (allow, restrict, lock); the page's Save writes it with the form.
function OwnExemptRow() {
  const q = useSiteSettings()
  const s = q.data?.settings.find((x) => x.key === K.assetsOwnExempt)
  if (!s) return null
  const a = ts.admin.assets
  return (
    <OpenRowsProvider>
      <ul className="-mx-3">
        <SiteRow
          key={JSON.stringify(s.site)}
          s={s}
          title={a.ownExemptTitle}
          help={a.ownExemptHelp}
          label={a.ownExemptLabel}
        />
      </ul>
    </OpenRowsProvider>
  )
}

// The parts of the form the page counts when they are changed: each is a part of the policy, with its own refusals.
type Part = 'remotes' | 'hosts' | 'local'
const PART_OF_FIELD: Record<keyof Values, Part> = {
  require: 'remotes',
  scope: 'remotes',
  grace: 'remotes',
  separate: 'remotes',
  assetsScope: 'remotes',
  assetsGrace: 'remotes',
  hosts: 'hosts',
  maxMiB: 'local',
}
const partId = (part: Part) => `storage:${part}`

function StorageForm({ data }: { data: AdminStorage }) {
  const save = useSaveAdminStorage()
  const store = useSettingsDraft()?.store
  // A remote through one platform can be required: every provider but a plain address (2.7b's connections), and
  // the stored one even when the server no longer lists it.
  const connections = useConnections()
  const listed = (connections.data?.providers ?? [])
    .filter((p) => p.type !== 'git')
    .map((p) => ({ id: p.id, name: p.name }))
  const stored = data.remotes.require
  const platforms =
    stored !== 'any' && !listed.some((p) => p.id === stored) ? [...listed, { id: stored, name: stored }] : listed
  const a = ts.admin
  // Joined, the attachments' own values are not read: they stand as the notes' do.
  const own = data.assets.separate
  const base: Values = {
    require: data.remotes.require,
    scope: data.remotes.scope,
    grace: String(data.remotes.graceDays),
    separate: own,
    assetsScope: own ? data.assets.scope : data.remotes.scope,
    assetsGrace: String(own ? data.assets.graceDays : data.remotes.graceDays),
    hosts: data.hosts.allowed.join('\n'),
    maxMiB: text(data.localSpaces.maxBytes, MIB),
  }
  const form = useFormValues<Values>(base)
  const { require, scope, grace, separate, assetsScope, assetsGrace, hosts, maxMiB } = form.values
  const isChanged = (k: keyof Values) => form.changed.includes(k)
  // A refusal of the last save, shown beside the level it is about until something else is chosen.
  const [refusedSave, setRefusedSave] = useState<{ part: 'notes' | 'assets'; code: string } | null>(null)
  const set = (patch: Partial<Values>) => {
    setRefusedSave(null)
    form.set(patch)
  }
  // The platform and the days are chosen only with a level that asks for repositories.
  const asks = asksForRepositories(scope)
  const assetsAsk = separate && asksForRepositories(assetsScope)
  const chooseLevel = (next: OwnLevel) =>
    // Where neither the stored level nor the chosen one asks, what was typed for a level only tried is dropped.
    set(
      asksForRepositories(next) || asksForRepositories(data.remotes.scope)
        ? { scope: next }
        : { scope: next, require: base.require, grace: base.grace },
    )
  const chooseAssetsLevel = (next: OwnLevel) =>
    set(
      asksForRepositories(next) || (own && asksForRepositories(data.assets.scope))
        ? { assetsScope: next }
        : { assetsScope: next, assetsGrace: base.assetsGrace },
    )
  // Turned on, the attachments begin as the notes are; turned off, nothing of theirs stays changed.
  const chooseSeparate = (on: boolean) =>
    set(
      on
        ? {
            separate: on,
            assetsScope: own ? data.assets.scope : scope,
            assetsGrace: own ? String(data.assets.graceDays) : grace,
          }
        : { separate: on, assetsScope: base.assetsScope, assetsGrace: base.assetsGrace },
    )

  // Why a choice is refused: the server says only that it is, so which of its rules is worked out from the settings.
  const settings = useSiteSettings().data?.settings
  const bucket = useSiteBucket().data
  const places = settings?.find((x) => x.key === 'storage.assets')?.site
  const locked = places?.lower.mode === 'lock' ? places.value : undefined
  const why = (code: string, part: 'notes' | 'assets'): string => {
    const r = tor.rules.refused
    if (code === 'provider_not_configured') return r.noPlatform
    if (code !== 'conflict') return ''
    const level = part === 'assets' ? assetsScope : scope
    const assetsAsked = asksForRepositories(separate ? assetsScope : scope)
    if ((part === 'assets' || !separate) && assetsAsked && locked === 'bucket') return r.bucketLocked
    if ((part === 'assets' || !separate) && assetsAsked && locked === 'space' && !asks) return r.spaceLocked
    if (part === 'assets' && level === 'off' && asks && !bucket?.bucket) return r.noBucket
    return r.noOwnPlace
  }
  const days = (v: string) => (/^\d+$/.test(v.trim()) && Number(v) <= 365 ? Number(v) : undefined)
  const levelsChanged = (['require', 'scope', 'grace', 'separate', 'assetsScope', 'assetsGrace'] as const).some(
    isChanged,
  )
  const params: StoragePreviewParams = {
    level: scope,
    require,
    graceDays: days(grace),
    assetsSeparate: separate,
    ...(separate ? { assetsLevel: assetsScope, assetsGraceDays: days(assetsGrace) } : {}),
  }
  const preview = useStoragePreview(levelsChanged ? params : null).data
  const refusal = levelsChanged && preview?.refused ? preview.refused : ''
  // A lock of where attachments go, or a missing bucket, is about the attachments when they have a level of their own.
  const refusedPart: 'notes' | 'assets' =
    separate &&
    ((asksForRepositories(assetsScope) && (!asks || locked === 'bucket')) ||
      (assetsScope === 'off' && asks && !!bucket && !bucket.bucket))
      ? 'assets'
      : 'notes'
  const refusedAt = (part: 'notes' | 'assets') =>
    refusal && refusedPart === part ? why(refusal, part) : refusedSave?.part === part ? why(refusedSave.code, part) : ''

  // Save writes what differs from the server, one setting after the other; a number out of its range is refused here,
  // before the server is asked, and the first refusal stops the rest. What was written before it stays written.
  const parts = [...new Set(form.changed.map((k) => PART_OF_FIELD[k]))]
  const { saving } = useDraftBlock(
    parts.map(partId),
    () => {
      const v = form.values
      const body: PutAdminStorage = {}
      const problems: [Part, string][] = []
      const g = parse(v.grace, 1, 0, false)
      const ag = v.separate ? parse(v.assetsGrace, 1, 0, false) : 0
      const max = parse(v.maxMiB, MIB, MIB, true)
      if (g === undefined || g === null || g > 365 || ag === undefined || ag === null || ag > 365)
        problems.push(['remotes', a.cache.invalid])
      if (max === undefined) problems.push(['local', a.cache.invalid])
      const list = v.hosts
        .split('\n')
        .map((h) => h.trim())
        .filter(Boolean)
      if (!data.hosts.fromFlag && (list.length === 0 || list.some((h) => /[\s/:@]/.test(h))))
        problems.push(['hosts', a.hosts.invalid])
      if (problems.length === 0) {
        const remotes: NonNullable<PutAdminStorage['remotes']> = {}
        if (data.remotes.require !== v.require) remotes.require = v.require
        if (data.remotes.scope !== v.scope) remotes.scope = v.scope
        if (data.remotes.graceDays !== g) remotes.graceDays = g!
        if (Object.keys(remotes).length > 0) body.remotes = remotes
        const assets: NonNullable<PutAdminStorage['assets']> = {}
        if (v.separate !== data.assets.separate) {
          assets.separate = v.separate
          if (v.separate) Object.assign(assets, { scope: v.assetsScope, graceDays: ag! })
        } else if (v.separate) {
          if (data.assets.scope !== v.assetsScope) assets.scope = v.assetsScope
          if (data.assets.graceDays !== ag) assets.graceDays = ag!
        }
        if (Object.keys(assets).length > 0) body.assets = assets
        if (!data.hosts.fromFlag && list.join('\n') !== data.hosts.allowed.join('\n')) body.hosts = { allowed: list }
        if (data.localSpaces.maxBytes !== max) body.localSpaces = { maxBytes: max! }
      }
      return async () => {
        for (const p of ['remotes', 'hosts', 'local'] as const) store?.setMessage(partId(p), null)
        setRefusedSave(null)
        if (problems.length > 0) {
          for (const [p, text] of problems) store?.setMessage(partId(p), { tone: 'error', text })
          return false
        }
        if (Object.keys(body).length > 0) {
          try {
            await save.mutateAsync(body)
          } catch (err) {
            // A rule that refuses the choice is told beside the choice; anything else above the part.
            if (err instanceof ApiError && (err.code === 'conflict' || err.code === 'provider_not_configured')) {
              // The answer is a code and no more: which part it is about is worked out, as before the save.
              setRefusedSave({ part: refusedPart, code: err.code })
              return false
            }
            store?.setMessage(partId(parts[0]), { tone: 'error', text: explain(err) })
            return false
          }
        }
        // Typed as the server keeps it now (a list of hosts is tidied, for one).
        form.reset()
        return true
      }
    },
    () => {
      setRefusedSave(null)
      form.reset()
    },
  )

  const aff = data.affected
  return (
    <div className={`grid ${SECTION_STACK}`} data-slot="storage-rules">
      <p className="text-sm text-muted-foreground">{a.intro}</p>
      <p className="text-xs text-muted-foreground">{a.git(data.git.version ?? '', data.git.partialClone)}</p>

      <BlockPart id={partId('remotes')}>
        <SettingsSection title={separate ? tor.rules.notes : a.remotes.title} description={a.remotes.help}>
          <BlockError id={partId('remotes')} />
          <LevelChoice
            label={separate ? tor.rules.notes : a.remotes.title}
            value={scope}
            onChange={chooseLevel}
            every={!separate}
            refused={refusedAt('notes')}
            disabled={saving}
          />
          <SettingsRows plain>
            <SettingsRow
              title={tor.rules.separate}
              help={separate ? tor.rules.separateOn : tor.rules.separateOff}
              changed={isChanged('separate')}
              inline
            >
              <Switch
                aria-label={tor.rules.separate}
                checked={separate}
                disabled={saving}
                onCheckedChange={chooseSeparate}
              />
            </SettingsRow>
          </SettingsRows>
          <Reveal open={separate}>
            {separate && (
              <div className="grid gap-2" data-slot="assets-levels">
                <div>
                  <h4 className="text-sm font-medium">{tor.rules.assets}</h4>
                  <p className="text-xs text-muted-foreground">{tor.rules.assetsHelp}</p>
                </div>
                <LevelChoice
                  label={tor.rules.assets}
                  value={assetsScope}
                  onChange={chooseAssetsLevel}
                  every={false}
                  refused={refusedAt('assets')}
                  disabled={saving}
                />
              </div>
            )}
          </Reveal>
          <PreviewBox preview={levelsChanged ? preview : undefined} separate={separate} />
          <SettingsRows plain>
            <SettingsRow title={a.remotes.graceDays} help={a.remotes.graceHelp} changed={isChanged('grace')}>
              <Input
                aria-label={a.remotes.graceDays}
                inputMode="numeric"
                value={grace}
                onChange={(e) => set({ grace: e.target.value })}
                className="w-28"
                disabled={!asks || saving}
              />
            </SettingsRow>
            {separate && (
              <SettingsRow
                title={tor.rules.assetsDays}
                help={tor.rules.assetsDaysHelp}
                changed={isChanged('assetsGrace')}
              >
                <Input
                  aria-label={tor.rules.assetsDays}
                  inputMode="numeric"
                  value={assetsGrace}
                  onChange={(e) => set({ assetsGrace: e.target.value })}
                  className="w-28"
                  disabled={!assetsAsk || saving}
                />
              </SettingsRow>
            )}
            <SettingsRow title={a.remotes.require} help={a.remotes.requireHelp} changed={isChanged('require')}>
              <NativeSelect
                disabled={(!asks && !assetsAsk) || saving}
                aria-label={a.remotes.require}
                value={require}
                onChange={(e) => set({ require: e.target.value })}
              >
                <option value="any">{a.remotes.requireOptions.any}</option>
                {platforms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {a.remotes.requireOptions.provider(p.name)}
                  </option>
                ))}
              </NativeSelect>
            </SettingsRow>
          </SettingsRows>
          {data.remotes.since && (
            <p className="text-xs text-muted-foreground">{a.remotes.since(absoluteTime(data.remotes.since))}</p>
          )}
          <p className="text-xs text-muted-foreground" data-slot="storage-affected">
            {a.remotes.affected(aff.inGrace, aff.overdue, aff.exempt ?? 0)}
            {data.assets.separate &&
              aff.assets &&
              ` ${tor.rules.affectedAssets(aff.assets.inGrace, aff.assets.overdue)}`}
          </p>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('hosts')}>
        <SettingsSection title={a.hosts.title} description={a.hosts.help}>
          <BlockError id={partId('hosts')} />
          <label className="grid gap-1.5 text-sm">
            <span className="flex flex-wrap items-center gap-x-2 font-medium">
              {a.hosts.label}
              {isChanged('hosts') && <ChangedMark className="pb-fade" />}
            </span>
            <Textarea
              rows={4}
              value={hosts}
              onChange={(e) => set({ hosts: e.target.value })}
              disabled={data.hosts.fromFlag || saving}
              wrapperClassName="max-w-md"
              className="font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {data.hosts.fromFlag && <p className="text-xs text-muted-foreground">{a.hosts.fromFlag}</p>}
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('local')}>
        <SettingsSection title={a.local.title} description={a.local.help}>
          <BlockError id={partId('local')} />
          <SettingsRows plain>
            <SettingsRow title={a.local.maxBytes} help={a.local.maxHelp} changed={isChanged('maxMiB')}>
              <Input
                disabled={saving}
                aria-label={a.local.maxBytes}
                inputMode="numeric"
                value={maxMiB}
                onChange={(e) => set({ maxMiB: e.target.value })}
                className="w-28"
              />
            </SettingsRow>
          </SettingsRows>
        </SettingsSection>
      </BlockPart>

      <SettingsSection title={a.cache.title} description={a.cache.help}>
        <p className="text-xs text-muted-foreground" data-slot="partial-automatic">
          {a.cache.automatic}
        </p>
      </SettingsSection>

      <SettingsSection title={a.assets.title} description={a.assets.help}>
        <OwnExemptRow />
      </SettingsSection>
    </div>
  )
}
