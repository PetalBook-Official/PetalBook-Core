import { useState, type ReactNode, type RefObject } from 'react'
import { toast } from 'sonner'
import { useBatchRunner, type BatchAnswer, type BatchRunner, type PeopleScope } from '@/api/people'
import { FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { tp } from '@/i18n/people'
import { tbl } from '@/i18n/blocking'
import { CsvBody, useCsvImport, type RoleOption } from './csvImport'
import { InviteNotes } from './InviteNotes'
import { inviteRole, type Adding } from './inviteRules'
import { PickBody, type Pick } from './PickBody'
import { DialogTabs, ResponsiveDialog } from './ResponsiveDialog'
import { useToldByToast } from '@/components/layout/useSpaceState'
import { Reveal, useOpening } from '@/components/ui/motion'

export type Tab = 'pick' | 'csv' | 'extra'

// Adding people (or groups) from a dialog: a picker of the tenant's own people or groups with several choices and
// a role, and a CSV file that is checked row by row before it is applied. `pick` adds the choices; `csvRun`
// sends the rows to the server's batch endpoint (a dry run to check, a real one to apply).
export function AddPeopleDialog(props: AddPeopleProps) {
  // Mounted only while open: a dialog opened again starts clean.
  return props.open ? <AddPeopleInner {...props} /> : null
}

interface AddPeopleProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  kind: 'people' | 'groups'
  roles?: RoleOption[]
  defaultRole?: string
  excluded?: ReadonlySet<string>
  // Where the picker searches people (the space or group being managed; the caller's own tenant by default).
  scope?: PeopleScope
  // Adds the picked ones with the chosen role; a refusal is thrown and shown in the dialog.
  pick?: (picks: Pick[], role: string) => Promise<void>
  csvRun?: BatchRunner
  csvHelp?: string
  mailPage?: string
  // What heads a refusal that comes after the dialog is gone (what was being done, without it).
  lost?: string
  // What is picked is invited, not added at once (a space of the personal home).
  invites?: boolean
  // Then what is said about an address that is chosen.
  adding?: Adding
  // A tab of its own after the others (the invitation link of a tenant).
  // `holds` is set while it shows something that cannot be shown again, `busy` while that is being made.
  extra?: { label: string; body: ReactNode; holds?: RefObject<boolean>; busy?: RefObject<boolean> }
  // The tab it opens on (the first it has by default).
  startOn?: Tab
}

function AddPeopleInner({
  open,
  onOpenChange,
  title,
  description,
  kind,
  roles,
  defaultRole = '',
  excluded = new Set<string>(),
  scope,
  pick,
  csvRun,
  csvHelp,
  mailPage,
  extra,
  startOn,
  lost,
  invites = false,
  adding,
}: AddPeopleProps) {
  const [tab, setTab] = useState<Tab>(startOn ?? (pick ? 'pick' : csvRun ? 'csv' : 'extra'))
  const [selected, setSelected] = useState<Map<string, Pick>>(new Map())
  const [role, setRole] = useState(defaultRole)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { told } = useToldByToast()
  const run = useBatchRunner(csvRun ?? (() => Promise.reject(new Error('no batch'))))
  const csv = useCsvImport(
    (rows, dryRun) => run.mutateAsync({ rows, dryRun }) as Promise<BatchAnswer>,
    roles,
    defaultRole,
    lost,
  )

  const tabBody = useOpening<HTMLDivElement>(tab)
  const invite = invites ? (adding ?? { mail: true, registration: true }) : undefined
  const chosen = inviteRole(roles ?? [], role, selected.keys())

  const tabs: { id: Tab; label: string }[] = []
  if (pick) tabs.push({ id: 'pick', label: tp.tabPick })
  if (csvRun) tabs.push({ id: 'csv', label: tp.tabCsv })
  if (extra) tabs.push({ id: 'extra', label: extra.label })

  const doPick = async () => {
    if (!pick || busy || selected.size === 0) return
    setBusy(true)
    setError('')
    try {
      await pick([...selected.values()], chosen.role)
      toast.success(invites ? tbl.members.sent(selected.size) : tp.addedN(selected.size))
      onOpenChange(false)
    } catch (e) {
      if (told(e, lost ?? title)) return
      setError(e instanceof Error ? e.message : tp.failed)
    }
    setBusy(false)
  }

  const applied = csv.answer !== null && !csv.answer.dryRun
  const unapplied = !applied && csv.text.trim() !== ''
  // Not while the rows are being applied or a link is being made: the answer holds what is shown only once.
  const onTheWay = () => (csv.busy && csv.answer !== null) || !!extra?.busy?.current
  // A CSV that was not applied, or a link that is shown only this once, is asked about before it goes.
  const lossOf = () => {
    const links = (applied && csv.answer!.results.some((r) => r.token)) || !!extra?.holds?.current
    return links ? tp.discardLinks : unapplied ? tp.discardCsv : null
  }
  const { ask, question } = useQuestion()
  const close = async () => {
    if (onTheWay()) return
    const loss = lossOf()
    if (loss && !(await ask(loss))) return
    onOpenChange(false)
  }
  // "Done" says the person is done with the links; a CSV left on another tab is still asked about.
  const done = async () => {
    if (onTheWay() || (unapplied && !(await ask(tp.discardCsv)))) return
    onOpenChange(false)
  }

  const cancel = (
    <Button type="button" variant="outline" onClick={() => void close()}>
      {tp.cancel}
    </Button>
  )
  let footer: ReactNode
  if (tab === 'pick')
    footer = (
      <>
        {cancel}
        <Button type="button" busy={busy && tp.adding} disabled={selected.size === 0} onClick={() => void doPick()}>
          {invites
            ? selected.size > 0
              ? tbl.members.inviteSelected(selected.size)
              : tbl.members.invite
            : selected.size > 0
              ? tp.addSelected(selected.size)
              : tp.addPeople}
        </Button>
      </>
    )
  else if (tab === 'csv') {
    footer = applied ? (
      <Button type="button" onClick={() => onOpenChange(false)}>
        {tp.done}
      </Button>
    ) : csv.answer === null ? (
      <>
        {cancel}
        <Button
          type="button"
          busy={csv.busy && tp.csv.checking}
          disabled={csv.text.trim() === ''}
          onClick={() => void csv.check()}
        >
          {tp.csv.check}
        </Button>
      </>
    ) : (
      <>
        <Button type="button" variant="outline" onClick={csv.reset}>
          {tp.csv.again}
        </Button>
        <Button
          type="button"
          busy={csv.busy && tp.csv.applying}
          disabled={csv.actionable === 0}
          onClick={() => void csv.apply()}
        >
          {tp.csv.apply(csv.actionable)}
        </Button>
      </>
    )
  } else
    footer = (
      <Button type="button" onClick={() => void done()}>
        {tp.done}
      </Button>
    )

  return (
    <ResponsiveDialog
      open={open}
      asks={() => onTheWay() || lossOf() !== null}
      onOpenChange={(o) => !o && void close()}
      title={title}
      description={description}
      footer={footer}
    >
      {question}
      <div className="grid gap-4 py-1">
        {tabs.length > 1 && <DialogTabs tabs={tabs} value={tab} onChange={setTab} />}
        <div ref={tabBody} className="flex flex-col gap-4">
          {tab === 'pick' && (
            <>
              <PickBody {...{ kind, selected, setSelected, excluded, scope, invite }} />
              {roles && (
                <div className="grid gap-1.5 sm:max-w-56">
                  <Label htmlFor="add-people-role">{tp.role}</Label>
                  <NativeSelect id="add-people-role" value={chosen.role} onChange={(e) => setRole(e.target.value)}>
                    {chosen.options.map((r) => (
                      <option key={r.value} value={r.value} disabled={r.disabled} title={r.title}>
                        {r.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
              <InviteNotes address={chosen.address} adding={invite} />
              <Reveal open={!!error}>
                <FormMessage>{error}</FormMessage>
              </Reveal>
            </>
          )}
          {tab === 'csv' && <CsvBody csv={csv} roles={roles} help={csvHelp ?? ''} mailPage={mailPage} />}
          {tab === 'extra' && extra?.body}
        </div>
      </div>
    </ResponsiveDialog>
  )
}
