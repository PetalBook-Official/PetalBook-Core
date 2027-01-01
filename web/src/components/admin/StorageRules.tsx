import { failedKey, useSaveAdminStorage, useSiteSettings, useStoragePolicy, useStoragePreview } from '@/api/admin'
import { asksForRepositories, K } from '@/api/settingsFold'
import { useConnections } from '@/api/hooks'
import { ApiError } from '@/api/client'
import { useSiteBucket } from '@/api/siteBucket'
import type { AdminStorage, OwnLevel, PutAdminStorage, StoragePreviewParams } from '@/api/types'
import { ErrorState } from '@/components/common'
import { useState, type ComponentProps } from 'react'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Badge, badgeWraps } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Reveal } from '@/components/ui/motion'
import { absoluteTime } from '@/lib/time'
import { SettingLine, SiteRow } from './SettingsPanel'
import { LevelChoice, PreviewBox } from './StorageLevels'
import { USUAL } from './settings/units'
import { amount, UsualValue } from './settings/UsualValue'
import { BlockError, BlockPart } from './settings/Changed'
import { LayerRules } from './settings/LayerRule'
import { useBlockMessage, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { t } from '@/i18n'
import { tor } from '@/i18n/ownRepo'
import { ts } from '@/i18n/storage'
import { tt } from '@/i18n/tenants'
import { CARD_EDGE, SECTION_STACK_Y } from '@/lib/density'

const MIB = 1024 ** 2

// The site's storage policy (docs/api.md, "Server storage"): how far repositories of people's own are asked for, the
// hosts they may be on, and the limit on spaces that have none (how much disk the server may use and what it reclaims is
// the budget's, StorageBudget). It is the form of the group of repositories on the settings tab of the storage section.
export function StorageRulesForm() {
  const storage = useStoragePolicy()
  if (storage.isPending) return <SectionSkeleton sections={3} />
  if (storage.isError)
    return (
      <ErrorState
        error={storage.error}
        message={t.fmt.labeled(ts.admin.loadFailed, storage.error.message)}
        onRetry={() => void storage.refetch()}
      />
    )
  return <StorageForm data={storage.data} />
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
    <ul className="-mx-3">
      <SiteRow
        key={JSON.stringify(s.site)}
        s={s}
        title={a.ownExemptTitle}
        help={a.ownExemptHelp}
        label={a.ownExemptLabel}
      />
    </ul>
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
const lineId = (field: keyof Values) => `storage-line:${field}`
const FIELDS = Object.keys(PART_OF_FIELD) as (keyof Values)[]
// The field a refusal of the server is about, by the setting it names.
const FIELD_OF_KEY: Record<string, keyof Values> = {
  [K.remotesRequire]: 'require',
  [K.remotesScope]: 'scope',
  [K.remotesGraceDays]: 'grace',
  [K.assetsSeparate]: 'separate',
  [K.assetsScope]: 'assetsScope',
  [K.assetsGraceDays]: 'assetsGrace',
  [K.hosts]: 'hosts',
  [K.localMaxBytes]: 'maxMiB',
}
// A warning that stands on the page without anything being opened.
const NOTE = `rounded-md border bg-muted/40 px-3 py-2 text-xs break-words text-muted-foreground ${CARD_EDGE}`
// The number fields of a line, and the unit beside each.
const NUMBER = 'w-28'

// After a save that was refused, the line of the refusal is brought into view: a frame after the page's own move to the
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

// A line of this page: what it says after a save is kept by the page's draft under its id. `refused`: why the server
// would not take what is chosen.
function RuleLine({
  field,
  refused,
  onUndo,
  ...row
}: Omit<ComponentProps<typeof SettingLine>, 'rowId' | 'settingKey' | 'message'> & {
  field: keyof Values
  refused?: string
}) {
  const id = lineId(field)
  const [message, setMessage] = useBlockMessage(id)
  return (
    <SettingLine
      {...row}
      edits={Object.keys(FIELD_OF_KEY).find((k) => FIELD_OF_KEY[k] === field)}
      rowId={id}
      settingKey={id}
      message={refused ? { tone: 'error', text: refused } : message}
      onUndo={() => {
        setMessage(null)
        onUndo()
      }}
    />
  )
}

// The hosts in a few words: the first one and how many there are.
function hostsValue(text: string): string {
  const list = text
    .split('\n')
    .map((h) => h.trim())
    .filter(Boolean)
  if (list.includes('*')) return ts.admin.hosts.any
  if (list.length === 0) return ts.admin.unset
  return list.length === 1 ? list[0] : ts.admin.hosts.more(list[0], list.length)
}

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
  const previewDays = (v: string) => (/^\d+$/.test(v.trim()) && Number(v) <= 365 ? Number(v) : undefined)
  const levelsChanged = (['require', 'scope', 'grace', 'separate', 'assetsScope', 'assetsGrace'] as const).some(
    isChanged,
  )
  const params: StoragePreviewParams = {
    level: scope,
    require,
    graceDays: previewDays(grace),
    assetsSeparate: separate,
    ...(separate ? { assetsLevel: assetsScope, assetsGraceDays: previewDays(assetsGrace) } : {}),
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
  // The lines that are on the page. The days and the platform are there where a level asks, and where something typed
  // in one is still to be saved.
  const shown: Record<keyof Values, boolean> = {
    scope: true,
    separate: true,
    assetsScope: separate,
    grace: asks || isChanged('grace'),
    assetsGrace: separate && (assetsAsk || isChanged('assetsGrace')),
    require: asks || assetsAsk || isChanged('require'),
    hosts: true,
    maxMiB: true,
  }

  // Save writes what differs from the server, one setting after the other; a number out of its range is refused here,
  // before the server is asked, and the first refusal stops the rest. What was written before it stays written.
  const parts = [...new Set(form.changed.map((k) => PART_OF_FIELD[k]))]
  const { saving } = useDraftBlock(
    parts.map(partId),
    () => {
      const v = form.values
      const body: PutAdminStorage = {}
      const problems: [keyof Values, string][] = []
      const g = parse(v.grace, 1, 0, false)
      const ag = v.separate ? parse(v.assetsGrace, 1, 0, false) : 0
      const max = parse(v.maxMiB, MIB, MIB, true)
      if (g === undefined || g === null || g > 365) problems.push(['grace', a.cache.invalid])
      if (ag === undefined || ag === null || ag > 365) problems.push(['assetsGrace', a.cache.invalid])
      if (max === undefined) problems.push(['maxMiB', a.cache.invalid])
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
        for (const f of FIELDS) store?.setMessage(lineId(f), null)
        setRefusedSave(null)
        if (problems.length > 0) {
          for (const [f, text] of problems) store?.setMessage(lineId(f), { tone: 'error', text })
          bringIntoView(lineId(problems[0][0]))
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
              bringIntoView(lineId(refusedPart === 'notes' ? 'scope' : 'assetsScope'))
              return false
            }
            // In the line the server names, where that line is on the page; else under its part.
            const named = FIELD_OF_KEY[failedKey(err) ?? '']
            const field = named && shown[named] ? named : undefined
            const where = field ? lineId(field) : partId(named ? PART_OF_FIELD[named] : parts[0])
            store?.setMessage(where, { tone: 'error', text: explain(err) })
            bringIntoView(where)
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

  const line = (field: keyof Values) => ({
    field,
    changed: isChanged(field),
    undoDisabled: saving,
    onUndo: () => form.drop([field]),
  })
  const days = (v: string) => (v.trim() === '' ? a.unset : a.remotes.days(v.trim()))
  const graceField = (field: 'grace' | 'assetsGrace', label: string, key: string, off: boolean) => (
    <UsualValue
      label={label}
      unit="days"
      usual={USUAL[key]}
      say={(n) => amount('days', n!)}
      value={form.values[field].trim() === '' ? null : Number(form.values[field])}
      disabled={off || saving}
      range={[0, 365]}
      onChange={(n) => set({ [field]: n === null || n === undefined ? '' : String(n) })}
    />
  )
  const numberField = (field: 'maxMiB', label: string, unit: string) => (
    <div className="flex items-center gap-2 text-sm">
      <Input
        aria-label={label}
        inputMode="numeric"
        value={form.values[field]}
        onChange={(e) => set({ [field]: e.target.value })}
        className={NUMBER}
        disabled={saving}
      />
      <span aria-hidden="true" className="text-muted-foreground">
        {unit}
      </span>
    </div>
  )
  // How many spaces the requirement asks something of: a line of its own only where there is one.
  const aff = data.affected
  const assetsAffected = data.assets.separate ? aff.assets : undefined
  const counted = [
    aff.overdue ? a.remotes.overdueShort(aff.overdue) : '',
    aff.inGrace ? a.remotes.inGraceShort(aff.inGrace) : '',
    aff.exempt ? a.remotes.exemptShort(aff.exempt) : '',
  ]
  if (assetsAffected) {
    const of = [
      assetsAffected.overdue ? a.remotes.overdueShort(assetsAffected.overdue) : '',
      assetsAffected.inGrace ? a.remotes.inGraceShort(assetsAffected.inGrace) : '',
    ].filter(Boolean)
    if (of.length > 0) counted.push(tor.rules.assetsCounts(of.join(a.remotes.and)))
  }
  const summary = counted.filter(Boolean).join(a.remotes.and)
  const affected = (
    <p className="text-xs text-muted-foreground" data-slot="storage-affected">
      {a.remotes.affected(aff.inGrace, aff.overdue, aff.exempt ?? 0)}
      {assetsAffected && ` ${tor.rules.affectedAssets(assetsAffected.inGrace, assetsAffected.overdue)}`}
    </p>
  )
  const since = data.remotes.since && (
    <p className="text-xs text-muted-foreground" data-slot="storage-since">
      {a.remotes.since(absoluteTime(data.remotes.since))}
    </p>
  )
  const gitSays = a.git(data.git.version ?? '', data.git.partialClone)
  const platformName = platforms.find((p) => p.id === require)?.name ?? require
  return (
    <div className={`min-w-0 ${SECTION_STACK_Y}`} data-slot="storage-rules">
      {!data.git.partialClone && (
        <p role="status" className={NOTE} data-slot="git-note">
          {gitSays}
        </p>
      )}

      <SettingsSection
        title={a.where}
        help={
          <div className="grid gap-2">
            <p className="font-medium text-foreground">{a.intro}</p>
            <p>{a.remotes.help}</p>
            <p className="font-medium text-foreground">{a.cache.title}</p>
            <p>{a.cache.help}</p>
            <p data-slot="partial-automatic">{a.cache.automatic}</p>
            {data.git.partialClone && <p>{gitSays}</p>}
          </div>
        }
      >
        <div>
          <BlockPart id={partId('remotes')}>
            <BlockError id={partId('remotes')} />
            <ul className="-mx-3">
              <RuleLine
                {...line('scope')}
                onUndo={() => chooseLevel(base.scope)}
                name={separate ? tor.rules.notes : a.remotes.title}
                value={a.remotes.scopeOptions[scope]}
                refused={refusedAt('notes')}
              >
                <LevelChoice
                  label={separate ? tor.rules.notes : a.remotes.title}
                  value={scope}
                  onChange={chooseLevel}
                  every={!separate}
                  disabled={saving}
                />
                {since}
                {!summary && affected}
              </RuleLine>
              <RuleLine
                {...line('separate')}
                onUndo={() => chooseSeparate(base.separate)}
                name={tor.rules.separate}
                help={separate ? tor.rules.separateOn : tor.rules.separateOff}
                control={
                  <Switch
                    aria-label={tor.rules.separate}
                    checked={separate}
                    disabled={saving}
                    onCheckedChange={chooseSeparate}
                  />
                }
              />
              <li>
                <Reveal open={separate}>
                  {separate && (
                    <ul data-slot="assets-levels">
                      <RuleLine
                        {...line('assetsScope')}
                        onUndo={() => chooseAssetsLevel(base.assetsScope)}
                        name={tor.rules.assets}
                        value={a.remotes.scopeOptions[assetsScope]}
                        help={tor.rules.assetsHelp}
                        refused={refusedAt('assets')}
                      >
                        <LevelChoice
                          label={tor.rules.assets}
                          value={assetsScope}
                          onChange={chooseAssetsLevel}
                          every={false}
                          disabled={saving}
                        />
                      </RuleLine>
                    </ul>
                  )}
                </Reveal>
              </li>
              <li>
                <Reveal open={shown.grace}>
                  {shown.grace && (
                    <ul>
                      <RuleLine
                        {...line('grace')}
                        name={a.remotes.grace}
                        value={days(grace)}
                        help={a.remotes.graceHelp}
                      >
                        {graceField('grace', a.remotes.graceDays, K.remotesGraceDays, !asks)}
                      </RuleLine>
                    </ul>
                  )}
                </Reveal>
              </li>
              <li>
                <Reveal open={shown.assetsGrace}>
                  {shown.assetsGrace && (
                    <ul>
                      <RuleLine
                        {...line('assetsGrace')}
                        name={tor.rules.assetsGrace}
                        value={days(assetsGrace)}
                        help={tor.rules.assetsDaysHelp}
                      >
                        {graceField('assetsGrace', tor.rules.assetsDays, K.assetsGraceDays, !assetsAsk)}
                      </RuleLine>
                    </ul>
                  )}
                </Reveal>
              </li>
              <li>
                <Reveal open={shown.require}>
                  {shown.require && (
                    <ul>
                      <RuleLine
                        {...line('require')}
                        name={a.remotes.require}
                        value={
                          require === 'any' ? a.remotes.requireAny : a.remotes.requireOptions.provider(platformName)
                        }
                        help={a.remotes.requireHelp}
                      >
                        <div>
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
                        </div>
                      </RuleLine>
                    </ul>
                  )}
                </Reveal>
              </li>
              {summary && (
                <SettingLine
                  rowId="storage-line:affected"
                  settingKey="storage-line:affected"
                  name={a.remotes.existing}
                  value={summary}
                  changed={false}
                  undoDisabled
                  onUndo={() => {}}
                  message={null}
                >
                  {affected}
                </SettingLine>
              )}
              <li className="empty:hidden">
                <div className="px-3">
                  <PreviewBox preview={levelsChanged ? preview : undefined} separate={separate} />
                </div>
              </li>
            </ul>
          </BlockPart>

          <BlockPart id={partId('hosts')}>
            <BlockError id={partId('hosts')} />
            <ul className="-mx-3">
              <RuleLine
                {...line('hosts')}
                name={a.hosts.title}
                value={hostsValue(hosts)}
                help={a.hosts.help}
                marks={
                  data.hosts.fromFlag && (
                    <Badge variant="secondary" className={badgeWraps}>
                      {tt.settings.fromFlag}
                    </Badge>
                  )
                }
              >
                <Textarea
                  rows={4}
                  aria-label={a.hosts.label}
                  value={hosts}
                  onChange={(e) => set({ hosts: e.target.value })}
                  disabled={data.hosts.fromFlag || saving}
                  wrapperClassName="max-w-md"
                  className="font-mono text-xs"
                  autoComplete="off"
                  spellCheck={false}
                />
                {data.hosts.fromFlag && <p className="text-xs text-muted-foreground">{a.hosts.fromFlag}</p>}
              </RuleLine>
            </ul>
          </BlockPart>
        </div>
      </SettingsSection>

      <BlockPart id={partId('local')}>
        <SettingsSection title={a.local.title} help={a.local.help}>
          <BlockError id={partId('local')} />
          <ul className="-mx-3">
            <RuleLine
              {...line('maxMiB')}
              name={a.local.max}
              value={maxMiB.trim() === '' ? a.local.none : `${maxMiB.trim()} MiB`}
              help={a.local.maxHelp}
            >
              {numberField('maxMiB', a.local.maxBytes, 'MiB')}
            </RuleLine>
          </ul>
        </SettingsSection>
      </BlockPart>

      <SettingsSection title={a.assets.title} help={a.assets.help}>
        <OwnExemptRow />
      </SettingsSection>

      {/* The policy's write goes first, as a rule may refuse what the value asks for. */}
      <LayerRules
        keys={[K.remotesScope, K.assetsSeparate, K.assetsScope]}
        after={() => (parts.includes('remotes') ? partId('remotes') : undefined)}
      />
    </div>
  )
}
