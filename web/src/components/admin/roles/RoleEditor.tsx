import { useFadeUnder } from '@/lib/scrolledUnder'
import { useId, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useTenantSettings } from '@/api/admin'
import { useCreateRole, useRoleDetail, useUpdateRole } from '@/api/roles'
import type { CustomRole, RoleLevel, RoleLimits } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { DialogTabs, ResponsiveDialog, dialogPanelId, dialogTabId } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import { SPACE_KEYS, featureLabel, grantableGroups } from '@/lib/roleKeys'
import { ROLE_TEMPLATES, type RoleTemplateId } from '@/lib/roleTemplates'
import { tr } from '@/i18n/roles'
import { DeleteRoleDialog } from './DeleteRoleDialog'
import { RoleHolders } from './RoleHolders'
import { roleError, useRolesAccess } from './useRolesAccess'
import { Checkbox } from '@/components/ui/checkbox'
import { Reveal } from '@/components/ui/motion'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { CARD_EDGE } from '@/lib/density'

export type EditorTarget = { mode: 'create'; level: RoleLevel } | { mode: 'edit'; role: CustomRole }

const FORM = 'role-editor-form'

export type EditorTab = 'role' | 'holders'

// Making and changing a role: its name, its description and what it holds. An organization role holds some of the
// organization's permissions, as a checklist grouped by area; a space role holds some of the four a space has (reading
// is always on). Someone who may only read roles sees the same dialog with nothing to change. An organization role that
// exists has a second tab for its holders, to give it to more people and groups or take it back; they change at once,
// so that tab has nothing to save. Deleting is asked for at the end of the role's own tab, apart from the buttons that
// save.
export function RoleEditor({
  tenant,
  target,
  limits,
  initialTab = 'role',
  onClose,
}: {
  tenant: string
  target: EditorTarget
  limits: RoleLimits
  initialTab?: EditorTab
  onClose: () => void
}) {
  const { canManage } = useRolesAccess()
  const role = target.mode === 'edit' ? target.role : null
  const level: RoleLevel = role ? role.scope : (target as { level: RoleLevel }).level
  const create = useCreateRole(tenant)
  const update = useUpdateRole(tenant)
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [keys, setKeys] = useState<Set<string>>(new Set(role?.keys ?? (level === 'space' ? ['space.read'] : [])))
  const [started, setStarted] = useState<'blank' | RoleTemplateId>('blank')
  const settings = useTenantSettings(tenant)
  const [nameError, setNameError] = useState('')
  const [descriptionError, setDescriptionError] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const hasTabs = role !== null && level === 'tenant'
  const [tab, setTab] = useState<EditorTab>(hasTabs ? initialTab : 'role')
  const tabsId = useId()
  const fade = useFadeUnder()
  // The same read the holders tab makes (one cache entry), so the count in the tab follows a grant or a take back.
  const detail = useRoleDetail(tenant, role?.id ?? '', hasTabs)
  const holderCount = (detail.data?.role.people ?? role?.people ?? 0) + (detail.data?.role.groups ?? role?.groups ?? 0)
  const onHolders = hasTabs && tab === 'holders'
  const busy = create.isPending || update.isPending
  const readOnly = !canManage

  const toggle = (key: string, on: boolean) =>
    setKeys((prev) => {
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })

  // What a start put in the form (blank at first): the form counts as entered by the administrator as soon as it differs.
  const blankKeys = level === 'space' ? ['space.read'] : []
  // For a role that exists: what it was opened with.
  const [applied, setApplied] = useState({
    name: role?.name ?? '',
    description: role?.description ?? '',
    keys: role?.keys ?? blankKeys,
  })
  const [asking, setAsking] = useState<'blank' | RoleTemplateId | null>(null)
  const edited =
    name !== applied.name ||
    description !== applied.description ||
    keys.size !== applied.keys.length ||
    applied.keys.some((k) => !keys.has(k))
  const { ask, question } = useQuestion()
  const close = async () => {
    if (busy) return
    if (edited && !readOnly && !(await ask(tr.editor.discardEdits))) return
    onClose()
  }

  // A template fills the form in; a key behind a feature the organization lacks is left out, as it could not be saved.
  const fill = (id: 'blank' | RoleTemplateId) => {
    setStarted(id)
    setAsking(null)
    setNameError('')
    setDescriptionError('')
    let next = { name: '', description: '', keys: blankKeys }
    if (id !== 'blank') {
      const x = ROLE_TEMPLATES.find((r) => r.id === id)!
      const words = tr.templates[id]
      const lacking = new Set(
        grantableGroups()
          .flatMap((g) => g.keys)
          .filter(
            (k) => k.feature !== '' && settings.data?.settings.find((s) => s.key === k.feature)?.effective === false,
          )
          .map((k) => k.name),
      )
      next = {
        name: [...words.name].slice(0, limits.name).join(''),
        description: [...words.description].slice(0, limits.description).join(''),
        keys: x.keys.filter((k) => !lacking.has(k)),
      }
    }
    setApplied(next)
    setName(next.name)
    setDescription(next.description)
    setKeys(new Set(next.keys))
  }
  // What was entered is replaced only when the administrator says so.
  const start = (id: 'blank' | RoleTemplateId) => (edited ? setAsking(id) : fill(id))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || readOnly) return
    setError('')
    const trimmed = name.trim()
    const problem =
      trimmed === ''
        ? tr.editor.nameRequired
        : [...trimmed].length > limits.name
          ? tr.editor.nameTooLong(limits.name)
          : ''
    const longDescription =
      [...description.trim()].length > limits.description ? tr.editor.descriptionTooLong(limits.description) : ''
    setNameError(problem)
    setDescriptionError(longDescription)
    if (problem || longDescription) return
    const chosen =
      level === 'space' ? SPACE_KEYS.map((k) => k.key).filter((k) => keys.has(k) || k === 'space.read') : [...keys]
    try {
      if (role) {
        await update.mutateAsync({ id: role.id, name: trimmed, description: description.trim(), keys: chosen })
        toast.success(tr.editor.saved)
      } else {
        const made = await create.mutateAsync({
          scope: level,
          name: trimmed,
          description: description.trim(),
          keys: chosen,
        })
        toast.success(tr.editor.created(made.role.name))
      }
      onClose()
    } catch (err) {
      const code = (err as { code?: string }).code
      // A name the rules or the organization refuse is told at the name.
      if (code === 'role_exists' || code === 'invalid_role') setNameError(roleError(err))
      else setError(roleError(err))
    }
  }

  const title = role
    ? readOnly
      ? tr.editor.viewTitle
      : tr.editor.editTitle
    : level === 'space'
      ? tr.editor.createSpaceTitle
      : tr.editor.createTitle
  return (
    <>
      <ResponsiveDialog
        open
        asks={!readOnly}
        onOpenChange={(o) => !o && void close()}
        title={title}
        footer={
          onHolders || readOnly ? (
            <Button type="button" variant="outline" onClick={() => void close()}>
              {tr.editor.close}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => void close()}>
                {tr.editor.cancel}
              </Button>
              <Button type="submit" form={FORM} busy={busy && (role ? tr.editor.saving : tr.editor.creating)}>
                {role ? tr.editor.save : tr.editor.create}
              </Button>
            </>
          )
        }
      >
        <div className="grid min-w-0 grid-cols-1 gap-4 py-1" data-slot="role-editor">
          {question}
          {hasTabs && (
            // The tabs stay at the top while the role's long list scrolls under them.
            <div
              ref={fade}
              className="pb-fade-under [--fade-ground:var(--popover)] sticky top-0 z-10 -mx-1 bg-popover px-1 pb-1"
            >
              <DialogTabs
                idPrefix={tabsId}
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'role', label: tr.editor.tabRole },
                  { id: 'holders', label: tr.editor.tabHolders(holderCount) },
                ]}
              />
            </div>
          )}
          {/* Kept in place and hidden while the holders show, so what was typed is still there on coming back. */}
          <div
            className="min-w-0"
            hidden={onHolders}
            {...(hasTabs && {
              role: 'tabpanel',
              id: dialogPanelId(tabsId, 'role'),
              'aria-labelledby': dialogTabId(tabsId, 'role'),
            })}
          >
            <div className="grid min-w-0 grid-cols-1 gap-5">
              <form id={FORM} className="grid min-w-0 grid-cols-1 gap-4" onSubmit={(e) => void submit(e)} noValidate>
                {!role && !readOnly && (
                  <TemplatePicker
                    level={level}
                    value={started}
                    onPick={start}
                    asking={asking !== null}
                    onReplace={() => asking && fill(asking)}
                    onKeep={() => setAsking(null)}
                  />
                )}
                <Field
                  label={tr.editor.name}
                  requiredMark
                  help={tr.editor.nameHelp(limits.name)}
                  error={nameError}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  readOnly={readOnly}
                  className="h-10"
                  autoComplete="off"
                  autoFocus={!role}
                />
                <Field
                  label={tr.editor.description}
                  help={tr.editor.descriptionHelp(limits.description)}
                  error={descriptionError}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  readOnly={readOnly}
                  className="h-10"
                  autoComplete="off"
                />
                {level === 'tenant' ? (
                  <KeyChecklist tenant={tenant} keys={keys} onToggle={toggle} readOnly={readOnly} />
                ) : (
                  <SpacePermissions keys={keys} onToggle={toggle} readOnly={readOnly} />
                )}
                <FormNotice>{error}</FormNotice>
              </form>
              {role && !readOnly && (
                <section
                  className={`flex min-w-0 flex-col gap-3 rounded-lg border border-destructive/30 p-3 @lg/dialog:flex-row @lg/dialog:items-center @lg/dialog:justify-between ${CARD_EDGE}`}
                  data-slot="role-delete"
                >
                  <p className="min-w-0 text-sm text-muted-foreground">{tr.editor.deleteHelp}</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 text-destructive"
                    onClick={() => setDeleting(true)}
                  >
                    {tr.editor.deleteRole}
                  </Button>
                </section>
              )}
            </div>
          </div>
          {hasTabs && (
            <div
              className="min-w-0"
              hidden={!onHolders}
              role="tabpanel"
              id={dialogPanelId(tabsId, 'holders')}
              aria-labelledby={dialogTabId(tabsId, 'holders')}
            >
              {role && onHolders && <RoleHolders tenant={tenant} role={role} canManage={!readOnly} />}
            </div>
          )}
        </div>
      </ResponsiveDialog>
      {deleting && role && (
        <DeleteRoleDialog tenant={tenant} role={role} onClose={() => setDeleting(false)} onDeleted={onClose} />
      )}
    </>
  )
}

// The organization's permissions a role may hold, by area. Only the keys a custom role may hold are offered; one that
// needs a feature the organization does not have is shown disabled with the reason (and can still be unticked when the
// role holds it).
function KeyChecklist({
  tenant,
  keys,
  onToggle,
  readOnly,
}: {
  tenant: string
  keys: ReadonlySet<string>
  onToggle: (key: string, on: boolean) => void
  readOnly: boolean
}) {
  const settings = useTenantSettings(tenant)
  const groups = grantableGroups()
  const total = groups.reduce((n, g) => n + g.keys.length, 0)
  const off = (feature: string) =>
    feature !== '' && settings.data?.settings.find((s) => s.key === feature)?.effective === false
  const helpId = useId()
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3" data-slot="role-keys">
      <div className="grid grid-cols-1 gap-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="text-sm font-medium" id={`${helpId}-label`}>
            {tr.editor.keys}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {tr.editor.selected(
              [...keys].filter((k) => groups.some((g) => g.keys.some((x) => x.name === k))).length,
              total,
            )}
          </span>
        </div>
        <p className="text-xs text-muted-foreground" id={helpId}>
          {tr.editor.keysHelp}
        </p>
      </div>
      {groups.map((g) => (
        <fieldset key={g.area} className="grid min-w-0 grid-cols-1 gap-1" data-area={g.area} aria-describedby={helpId}>
          <legend className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground">{g.label}</legend>
          <ul className="grid min-w-0 grid-cols-1 gap-2 @lg/dialog:grid-cols-2">
            {g.keys.map((k) => {
              const on = keys.has(k.name)
              const lacking = off(k.feature)
              const disabled = readOnly || (lacking && !on)
              return (
                <li key={k.name} className="min-w-0 rounded-lg border">
                  <label
                    className={`${CHECK_LABEL} min-h-11 min-w-0 gap-x-3 px-3 py-2 text-sm ${CARD_EDGE} ${disabled ? 'opacity-60' : 'cursor-pointer hover:bg-muted/50'}`}
                  >
                    <Checkbox
                      className={CHECK_LINE}
                      checked={on}
                      disabled={disabled}
                      data-key={k.name}
                      title={k.name}
                      onChange={(e) => onToggle(k.name, e.target.checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium">{k.label}</span>
                      <span className="block break-words text-xs text-muted-foreground">{k.text}</span>
                      {lacking && (
                        <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">
                          {tr.editor.needs(featureLabel(k.feature))}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </fieldset>
      ))}
    </div>
  )
}

// The four permissions of a space role: reading is always on, the others are chosen.
function SpacePermissions({
  keys,
  onToggle,
  readOnly,
}: {
  keys: ReadonlySet<string>
  onToggle: (key: string, on: boolean) => void
  readOnly: boolean
}) {
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-1" data-slot="role-permissions">
      <legend className="mb-0.5 text-sm font-medium">{tr.editor.keys}</legend>
      <p className="mb-1 text-xs text-muted-foreground">{tr.editor.spaceKeysHelp}</p>
      <ul className="grid min-w-0 grid-cols-1 divide-y divide-border/60 rounded-lg border">
        {SPACE_KEYS.map(({ key, permission }) => {
          const always = permission === 'read'
          return (
            <li key={key} className="min-w-0">
              <label
                className={`${CHECK_LABEL} min-h-11 min-w-0 gap-x-3 px-3 py-2 text-sm ${CARD_EDGE} ${always || readOnly ? 'opacity-60' : 'cursor-pointer hover:bg-muted/50'}`}
              >
                <Checkbox
                  className={CHECK_LINE}
                  checked={always || keys.has(key)}
                  disabled={always || readOnly}
                  data-key={key}
                  onChange={(e) => onToggle(key, e.target.checked)}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{tr.perm[permission]}</span>
                    {always && <span className="text-xs text-muted-foreground">{tr.editor.always}</span>}
                  </span>
                  <span className="block break-words text-xs text-muted-foreground">{tr.permHelp[permission]}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}

// How a new role starts: blank, or from a template of its level (a set of permissions that fits a common task).
function TemplatePicker({
  level,
  value,
  onPick,
  asking,
  onReplace,
  onKeep,
}: {
  level: RoleLevel
  value: 'blank' | RoleTemplateId
  onPick: (id: 'blank' | RoleTemplateId) => void
  asking: boolean
  onReplace: () => void
  onKeep: () => void
}) {
  const options = [
    { id: 'blank' as const, ...tr.templates.blank },
    ...ROLE_TEMPLATES.filter((x) => x.level === level).map((x) => ({ id: x.id, ...tr.templates[x.id] })),
  ]
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-1" data-slot="role-templates">
      <legend className="text-sm font-medium">{tr.editor.startTitle}</legend>
      <p className="mb-1 text-xs text-muted-foreground">{tr.editor.startHelp}</p>
      <Reveal open={!!asking}>
        {asking && (
          <div
            role="alert"
            data-slot="template-confirm"
            className={`mb-1 grid min-w-0 gap-2 rounded-lg border border-amber-600/40 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 ${CARD_EDGE}`}
          >
            <p>{tr.editor.replaceAsk}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={onKeep}>
                {tr.editor.keep}
              </Button>
              <Button type="button" onClick={onReplace}>
                {tr.editor.replace}
              </Button>
            </div>
          </div>
        )}
      </Reveal>
      <ul className="grid min-w-0 grid-cols-1 gap-2 @lg/dialog:grid-cols-2">
        {options.map((o) => (
          <li key={o.id} className="min-w-0">
            <button
              type="button"
              data-template={o.id}
              aria-pressed={value === o.id}
              onClick={() => onPick(o.id)}
              className={`flex min-h-11 w-full min-w-0 flex-col items-start rounded-lg border px-3 py-2 text-left text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 ${value === o.id ? 'border-brand bg-muted/40' : ''} ${CARD_EDGE}`}
            >
              <span className="font-medium">{o.name}</span>
              <span className="break-words text-xs text-muted-foreground">{o.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  )
}
