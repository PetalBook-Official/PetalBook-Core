import { useState } from 'react'
import { Plus, Settings2, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  useAdminGroups,
  useCreateGroup,
  useDeleteGroup,
  useGroupPeople,
  useGroupSpaces,
  useRemoveGroupPerson,
  useSetGroupAdmin,
  useUpdateGroup,
} from '@/api/admin'
import { peopleApi, usePickRunner } from '@/api/people'
import type { Group, GroupSource } from '@/api/types'
import { AddPeopleDialog } from '@/components/people/AddPeopleDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { Field, FormNotice } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { AdminPageActions } from './AdminPageHeader'
import { GroupRoles } from './roles/SubjectRoles'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import { DataTable, RowAction, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Rows } from '@/components/ui/motion'
import { useDebounced } from '@/lib/useDebounced'
import { useTablePrefs } from '@/lib/tablePrefs'
import { spaceRoleName } from '@/lib/roleNames'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { CARD_EDGE } from '@/lib/density'

const ta = tg.admin

// What a refusal of a group call means, in plain words.
export function groupError(e: unknown): string {
  if (!(e instanceof ApiError)) return ta.failed
  switch (e.code) {
    case 'exists':
      return ta.errors.exists
    case 'group_limit':
      return e.message || ta.errors.groupLimit
    case 'group_synced':
      return ta.errors.groupSynced
    case 'group_admin_viewer':
      return ta.errors.adminViewer
    case 'group_admin_inactive':
      return ta.errors.adminInactive
    case 'group_restricted':
      return ta.errors.restricted
    case 'forbidden':
      return ta.errors.forbidden
    case 'user_not_found':
      return ta.errors.userNotFound
    case 'not_found':
    case 'group_not_found':
      return ta.errors.notFound
    case 'invalid':
      return e.message || ta.errors.invalid
    default:
      return e.message || ta.failed
  }
}

// Every group on the server, a page at a time. Opening one shows its details, its
// people and the spaces it is in; deleting is asked about, and forced only when
// the group is still in use.
export function GroupsPanel() {
  const prefs = useTablePrefs('groups')
  const [text, setText] = useState('')
  const [source, setSource] = useState<GroupSource | ''>('')
  const q = useDebounced(text.trim(), 300)
  const groups = useAdminGroups(q, source)
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const items = groups.data?.pages.flatMap((p) => p.items) ?? []
  // The group being managed is read from the list, so a change shows at once.
  const open = items.find((g) => g.id === openId) ?? null

  const columns: Column<Group>[] = [
    {
      id: 'name',
      header: ta.name,
      required: true,
      min: 200,
      cell: (g) => (
        <div className="min-w-0">
          <button
            type="button"
            className="-my-2.5 block max-w-full truncate py-2.5 pointer-coarse:-my-3 pointer-coarse:py-3 text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:underline"
            onClick={() => setOpenId(g.id)}
          >
            {g.name}
          </button>
          {g.description && <div className="truncate text-xs text-muted-foreground">{g.description}</div>}
        </div>
      ),
    },
    {
      id: 'source',
      header: ta.source,
      min: 110,
      priority: 1,
      cell: (g) => <Badge variant={g.source === 'synced' ? 'secondary' : 'outline'}>{tg.sourceNames[g.source]}</Badge>,
    },
    { id: 'people', header: ta.people, min: 90, priority: 2, align: 'right', cell: (g) => g.people },
    { id: 'spaces', header: ta.spaces, min: 90, priority: 3, align: 'right', cell: (g) => g.spaces },
  ]

  return (
    <div className="min-w-0 space-y-4">
      <AdminPageActions>
        <Button type="button" onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" />
          {ta.create}
        </Button>
      </AdminPageActions>
      <DataTable
        toolbar={
          <ListToolbar
            search={{ value: text, onChange: setText, label: ta.search, placeholder: ta.searchPlaceholder }}
            help={<p>{ta.help}</p>}
            active={source !== ''}
            onClear={() => setSource('')}
          >
            <FilterChip
              name="source"
              label={ta.source}
              allLabel={ta.sourceAll}
              value={source}
              onChange={(v) => setSource(v as GroupSource | '')}
              options={[
                { value: 'local', label: tg.sourceNames.local },
                { value: 'synced', label: tg.sourceNames.synced },
              ]}
            />
          </ListToolbar>
        }
        card={{
          onOpen: (g) => setOpenId(g.id),
          render: (g) => (
            <>
              <div className="truncate font-medium">{g.name}</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <Badge variant={g.source === 'synced' ? 'secondary' : 'outline'}>{tg.sourceNames[g.source]}</Badge>
                <span>
                  {ta.people}: {g.people}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {ta.spaces}: {g.spaces}
                </span>
              </div>
            </>
          ),
        }}
        prefs={prefs}
        columns={columns}
        rows={items}
        rowId={(g) => g.id}
        rowLabel={(g) => g.name}
        rowAttrs={(g) => ({ 'data-group': g.id })}
        loading={groups.isPending}
        error={groups.isError && !groups.data ? t.fmt.labeled(ta.loadFailed, groups.error.message) : undefined}
        onRetry={() => void groups.refetch()}
        empty={q ? ta.noMatch(q) : source ? tc.lists.noMatch : ta.empty}
        actions={(g) => (
          <RowAction
            iconOnly
            icon={<Settings2 aria-hidden="true" />}
            label={ta.open}
            ariaLabel={t.fmt.labeled(ta.open, g.name)}
            onClick={() => setOpenId(g.id)}
          />
        )}
        footer={
          items.length > 0 ? (
            <div className="flex flex-col items-center gap-2">
              {groups.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={groups.isFetchingNextPage}
                  onClick={() => void groups.fetchNextPage()}
                >
                  {groups.isFetchingNextPage && <Spinner />}
                  {groups.isFetchingNextPage ? ta.loadingMore : ta.loadMore}
                </Button>
              )}
              <span className="text-xs text-muted-foreground">
                {groups.hasNextPage ? ta.loaded(items.length) : ta.allLoaded(items.length)}
              </span>
            </div>
          ) : undefined
        }
      />
      {creating && <CreateDialog onClose={() => setCreating(false)} onCreated={(g) => setOpenId(g.id)} />}
      {open && <GroupDialog group={open} onClose={() => setOpenId(null)} />}
    </div>
  )
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (g: Group) => void }) {
  const create = useCreateGroup()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [source, setSource] = useState<GroupSource>('local')
  const [error, setError] = useState('')
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (create.isPending) return
    if (name.trim() === '') return setError(ta.nameRequired)
    setError('')
    try {
      const g = await create.mutateAsync({ name: name.trim(), description: description.trim(), source })
      toast.success(ta.created(g.name))
      onClose()
      onCreated(g)
    } catch (err) {
      setError(groupError(err))
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={(e) => void submit(e)} noValidate>
          <DialogHeader>
            <DialogTitle>{ta.createTitle}</DialogTitle>
            <DialogDescription>{ta.createHelp}</DialogDescription>
          </DialogHeader>
          <Field
            label={ta.nameLabel}
            requiredMark
            help={ta.nameHelp}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoComplete="off"
          />
          <Field
            label={ta.description}
            help={ta.descriptionHelp}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            autoComplete="off"
          />
          <div className="grid gap-1.5">
            <Label htmlFor="group-source">{ta.sourceLabel}</Label>
            <NativeSelect
              id="group-source"
              value={source}
              onChange={(e) => setSource(e.target.value as GroupSource)}
              aria-describedby="group-source-help"
            >
              <option value="local">{tg.sourceNames.local}</option>
              <option value="synced">{tg.sourceNames.synced}</option>
            </NativeSelect>
            <p id="group-source-help" className="text-xs text-muted-foreground">
              {tg.sourceHelp[source]}
            </p>
          </div>
          <FormNotice>{error}</FormNotice>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {ta.cancel}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Spinner />}
              {create.isPending ? ta.creating : ta.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// One group: its name and description, its people and the spaces it is in. Only the name and the description wait for
// Save (in the footer); people, roles and spaces take effect as they are changed, each in its own section.
function GroupDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  const [asking, setAsking] = useState(false)
  const update = useUpdateGroup()
  const [name, setName] = useState(group.name)
  const [description, setDescription] = useState(group.description)
  const [error, setError] = useState('')
  const dirty = name.trim() !== group.name || description.trim() !== group.description
  const { ask, question } = useQuestion(dirty)
  const close = async () => {
    if (dirty && !(await ask(ta.discardEdits))) return
    onClose()
  }
  const submit = async (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (update.isPending || !dirty) return
    if (name.trim() === '') return setError(ta.nameRequired)
    setError('')
    try {
      await update.mutateAsync({ id: group.id, name: name.trim(), description: description.trim() })
      toast.success(ta.saved)
    } catch (err) {
      setError(groupError(err))
    }
  }
  return (
    <Dialog open asks onOpenChange={(o) => !o && void close()}>
      {question}
      <DialogContent scroll className="sm:max-w-2xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="leading-snug break-words">{group.name}</DialogTitle>
          <DialogDescription>
            {tg.sourceNames[group.source]} · {tg.sourceHelp[group.source]}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Details
            group={group}
            name={name}
            description={description}
            error={error}
            onName={setName}
            onDescription={setDescription}
            onSubmit={(e) => void submit(e)}
          />
          <People group={group} />
          <GroupRoles id={group.id} name={group.name} />
          <GroupSpaces group={group} />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" className="mr-auto text-danger-text" onClick={() => setAsking(true)}>
            {ta.delete}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => void close()}>
              {ta.close}
            </Button>
            <Button
              type="submit"
              form={DETAILS_FORM}
              disabled={!dirty || update.isPending}
              aria-busy={update.isPending || undefined}
            >
              {update.isPending ? ta.saving : ta.save}
            </Button>
          </div>
        </DialogFooter>
        {asking && <DeleteDialog group={group} onClose={() => setAsking(false)} onDeleted={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

const DETAILS_FORM = 'group-details-form'

// The fields of the name and description. Their Save is in the dialog's footer, which submits this form.
function Details({
  group,
  name,
  description,
  error,
  onName,
  onDescription,
  onSubmit,
}: {
  group: Group
  name: string
  description: string
  error: string
  onName: (v: string) => void
  onDescription: (v: string) => void
  onSubmit: (e: { preventDefault: () => void }) => void
}) {
  return (
    <form id={DETAILS_FORM} className="grid gap-3" onSubmit={onSubmit} noValidate aria-label={ta.details}>
      <h3 className="text-sm font-semibold">{ta.details}</h3>
      <div className="grid items-start gap-3 @xl:grid-cols-2">
        <Field
          label={ta.nameLabel}
          value={name}
          onChange={(e) => onName(e.target.value)}
          // Enter saves; the key is taken here so the browser's own submit does not run a second time.
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            onSubmit(e)
          }}
          maxLength={80}
          autoComplete="off"
        />
        <Field
          label={ta.description}
          value={description}
          onChange={(e) => onDescription(e.target.value)}
          maxLength={500}
          autoComplete="off"
        />
      </div>
      {group.mappedFrom.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {ta.mapped}: {group.mappedFrom.map((m) => ta.fromProvider(m.provider, m.value)).join(' · ')}
        </p>
      )}
      <FormNotice>{error}</FormNotice>
    </form>
  )
}

function People({ group }: { group: Group }) {
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 300)
  const people = useGroupPeople(group.id, q)
  const remove = useRemoveGroupPerson()
  const setAdmin = useSetGroupAdmin()
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const items = people.data?.pages.flatMap((p) => p.items) ?? []
  const local = group.source === 'local'
  const mark = async (userId: string, name: string, admin: boolean) => {
    setError('')
    try {
      await setAdmin.mutateAsync({ id: group.id, userId, admin })
      toast.success(admin ? ta.adminMarked(name) : ta.adminUnmarked(name))
    } catch (err) {
      setError(groupError(err))
    }
  }
  const drop = async (userId: string, name: string) => {
    setError('')
    try {
      await remove.mutateAsync({ id: group.id, userId })
      toast.success(ta.personRemoved(name))
    } catch (err) {
      setError(groupError(err))
    }
  }
  return (
    <section className="grid gap-3" aria-labelledby="group-people-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="group-people-heading" className="text-sm font-semibold">
          {ta.peopleTitle} <span className="font-normal text-muted-foreground tabular-nums">({group.people})</span>
        </h3>
        {local && (
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            {tp.add}
          </Button>
        )}
      </div>
      {!local && <p className="text-xs text-muted-foreground">{ta.syncedPeopleNote}</p>}
      <p className="text-xs text-muted-foreground">
        {ta.adminsNote(group.admins)} · {ta.adminHelp}
      </p>
      <Input
        type="search"
        data-ghost-text=""
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={ta.peopleSearch}
        aria-label={ta.peopleSearch}
        className="max-w-xs"
        autoComplete="off"
      />
      <FormNotice>{error}</FormNotice>
      {people.isPending ? (
        <PanelSkeleton />
      ) : people.isError && !people.data ? (
        <ErrorState error={people.error} message={people.error.message} onRetry={() => void people.refetch()} />
      ) : (
        <>
          {items.length === 0 && (
            <p className="pb-fade text-sm text-muted-foreground">{q ? ta.noPeopleMatch(q) : ta.noPeople}</p>
          )}
          <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden">
            {items.map((p) => (
              <li key={p.userId} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ${CARD_EDGE}`}>
                <div className="min-w-0 flex-1 basis-40">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{p.name}</span>
                    {p.admin && <Badge variant="secondary">{ta.adminBadge}</Badge>}
                    {p.disabled && <Badge variant="outline">{ta.disabledUser}</Badge>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{p.username}</div>
                  {p.from.length > 0 && (
                    <div className="truncate text-xs text-muted-foreground">
                      {ta.from} {p.from.map((f) => ta.fromProvider(f.provider, f.value)).join(' · ')}
                    </div>
                  )}
                </div>
                <RowMenu
                  label={t.fmt.labeled(tp.list.more, p.name)}
                  actions={[
                    {
                      label: p.admin ? ta.removeAdmin : ta.makeAdmin,
                      icon: p.admin ? <ShieldOff /> : <ShieldCheck />,
                      disabled: setAdmin.isPending,
                      onSelect: () => void mark(p.userId, p.name, !p.admin),
                    },
                    ...(local
                      ? [
                          {
                            label: ta.removePerson,
                            icon: <Trash2 />,
                            destructive: true,
                            disabled: remove.isPending,
                            onSelect: () => void drop(p.userId, p.name),
                          },
                        ]
                      : []),
                  ]}
                />
              </li>
            ))}
          </Rows>
        </>
      )}
      {people.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={people.isFetchingNextPage}
            onClick={() => void people.fetchNextPage()}
          >
            {people.isFetchingNextPage ? ta.loadingMore : ta.loadMore}
          </Button>
        </div>
      )}
      {local && (
        <AddPeopleDialogFor
          group={group}
          open={adding}
          onOpenChange={setAdding}
          members={new Set(items.map((p) => p.userId))}
        />
      )}
    </section>
  )
}

// Adding people to a local group from a dialog: pick them from a search of the tenant's people, or import a file.
function AddPeopleDialogFor({
  group,
  open,
  onOpenChange,
  members,
}: {
  group: Group
  open: boolean
  onOpenChange: (open: boolean) => void
  members: Set<string>
}) {
  const run = (rows: Parameters<typeof peopleApi.groupBatch>[1], dryRun: boolean) =>
    peopleApi.groupBatch(group.id, rows, dryRun)
  const pick = usePickRunner(run)
  return (
    <AddPeopleDialog
      open={open}
      onOpenChange={onOpenChange}
      title={ta.addPeople}
      description={tp.addHelp}
      kind="people"
      excluded={members}
      scope={{ group: group.id }}
      pick={pick}
      csvRun={run}
      csvHelp={tp.csv.help}
    />
  )
}

function GroupSpaces({ group }: { group: Group }) {
  const spaces = useGroupSpaces(group.id)
  const items = spaces.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <section className="grid gap-2" aria-labelledby="group-spaces-heading">
      <h3 id="group-spaces-heading" className="text-sm font-semibold">
        {ta.spacesTitle} <span className="font-normal text-muted-foreground tabular-nums">({group.spaces})</span>
      </h3>
      <p className="text-xs text-muted-foreground">{ta.spacesHelp}</p>
      {spaces.isPending ? (
        <PanelSkeleton />
      ) : spaces.isError && !spaces.data ? (
        <ErrorState error={spaces.error} message={spaces.error.message} onRetry={() => void spaces.refetch()} />
      ) : (
        <>
          {items.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{ta.noSpaces}</p>}
          <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden">
            {items.map((s) => (
              <li key={s.id} className={`flex items-center justify-between gap-3 px-3 py-2 text-sm ${CARD_EDGE}`}>
                <span className="min-w-0 truncate">{s.name}</span>
                <Badge variant="outline">{spaceRoleName(s.role, s.permissions, undefined, s.roleName)}</Badge>
              </li>
            ))}
          </Rows>
        </>
      )}
      {spaces.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={spaces.isFetchingNextPage}
            onClick={() => void spaces.fetchNextPage()}
          >
            {spaces.isFetchingNextPage ? ta.loadingMore : ta.loadMore}
          </Button>
        </div>
      )}
    </section>
  )
}

function DeleteDialog({ group, onClose, onDeleted }: { group: Group; onClose: () => void; onDeleted: () => void }) {
  const del = useDeleteGroup()
  const [error, setError] = useState('')
  // Set when the server says the group is still in use: the numbers, and a second, forced, button.
  const [inUse, setInUse] = useState<{ spaces: number; mappings: number } | null>(null)
  const run = async (force: boolean) => {
    if (del.isPending) return
    setError('')
    try {
      await del.mutateAsync({ id: group.id, force })
      toast.success(ta.deleted(group.name))
      onClose()
      onDeleted()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'group_in_use') {
        const b = err.body as { spaces?: number; mappings?: number } | undefined
        setInUse({ spaces: b?.spaces ?? 0, mappings: b?.mappings ?? 0 })
      } else {
        setError(groupError(err))
      }
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ta.deleteTitle(group.name)}</DialogTitle>
          <DialogDescription>{inUse ? ta.deleteInUse(inUse.spaces, inUse.mappings) : ta.deleteHelp}</DialogDescription>
        </DialogHeader>
        <FormNotice>{error}</FormNotice>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {ta.cancel}
          </Button>
          <Button type="button" variant="destructive" disabled={del.isPending} onClick={() => void run(inUse !== null)}>
            {del.isPending && <Spinner />}
            {inUse ? ta.deleteForce : ta.deleteConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
