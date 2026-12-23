// The Share dialog of a page or a space: its address to copy, what everyone in the organization may do, and who has it
// as a member. The question before the access becomes wider is a second step of the same dialog.

import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router'
import { Check, Copy, Users } from 'lucide-react'
import { useMembers } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { settingsPath } from '@/components/settings/sections'
import type { SettingsState } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Steps } from '@/components/ui/motion'
import { can } from '@/lib/permissions'
import { settingsPreload } from '@/lib/preload'
import { usePublicOrigin } from '@/lib/publicAddress'
import { tsh } from '@/i18n/sharing'
import { AccessControl, question, useAccessControl, type AccessControlState } from './OrganizationAccess'

export function ShareDialog({
  open,
  onOpenChange,
  space,
  page,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: SpaceInfo
  // The page shared, by its title; without one it is the space.
  page?: string
}) {
  // The first thing to do here is copying the link: the focus is on that button, not in the field beside it.
  const copy = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet className="sm:max-w-lg" initialFocus={copy}>
        <Body space={space} page={page} copy={copy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// Mounted only while open (and while it closes): it starts on its first step each time.
function Body({
  space,
  page,
  copy,
  onClose,
}: {
  space: SpaceInfo
  page?: string
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const control = useAccessControl(space)
  const asking = control.asking
  return (
    <Steps step={asking ? 'confirm' : 'main'} depth={asking ? 1 : 0} className="flex min-w-0 flex-col gap-4">
      {asking ? (
        <Confirm key="confirm" control={control} />
      ) : (
        <Main key="main" control={control} page={page} copy={copy} onClose={onClose} />
      )}
    </Steps>
  )
}

// The question before the access becomes wider. The focus is on the way back.
function Confirm({ control }: { control: AccessControlState }) {
  const org = control.query.data?.organization?.name ?? ''
  const q = question(control.space.name, org, control.asked)
  const busy = control.sent !== null
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{q.title}</DialogTitle>
        <DialogDescription>{q.text}</DialogDescription>
      </DialogHeader>
      <div className="flex justify-end gap-2 max-sm:pb-[env(safe-area-inset-bottom)] phone:*:flex-1">
        <Button ref={back} type="button" variant="outline" disabled={busy} onClick={control.cancel}>
          {tsh.back}
        </Button>
        <Button type="button" busy={busy} onClick={control.confirm}>
          {q.confirm}
        </Button>
      </div>
    </div>
  )
}

function Main({
  control,
  page,
  copy,
  onClose,
}: {
  control: AccessControlState
  page?: string
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const { space } = control
  const shared = control.query.data
  const root = useRef<HTMLDivElement>(null)
  // Back from the question: the focus returns to the choice it came from.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) root.current?.querySelector<HTMLElement>('[data-slot="access-select"]')?.focus()
    asked.current = false
    return () => void (asked.current = true)
  }, [])
  const heading = page === undefined ? tsh.access : tsh.spaceAccess(space.name)
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-4 max-sm:pb-[env(safe-area-inset-bottom)]">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{tsh.shareTitle(page ?? space.name)}</DialogTitle>
      </DialogHeader>
      <CopyLink button={copy} />
      {!space.personal && (
        <section className="grid min-w-0 gap-2">
          <h3 className="text-sm font-medium break-words">{heading}</h3>
          {page !== undefined && <p className="text-xs text-muted-foreground">{tsh.allPages}</p>}
          <AccessControl control={control} label={heading} />
        </section>
      )}
      {space.personal ? (
        <p className="text-xs text-muted-foreground">{tsh.personalSpace}</p>
      ) : (
        shared && (
          <MembersLine space={space} page={page !== undefined} open={shared.inEffect !== 'none'} onClose={onClose} />
        )
      )}
    </div>
  )
}

// The address shown is the one of what is shared: the page or the home of the space, at the address other people reach
// (lib/publicAddress). Where there is none to give, there is no link.
function CopyLink({ button }: { button: RefObject<HTMLButtonElement | null> }) {
  const origin = usePublicOrigin()
  const [path] = useState(() => window.location.pathname)
  const url = origin === null ? null : origin + path
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!copied) return
    const later = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(later)
  }, [copied])
  const copy = () => {
    setFailed(false)
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(url ?? ''))
      .then(
        () => setCopied(true),
        () => setFailed(true),
      )
  }
  const Icon = copied ? Check : Copy
  if (url === null) return null
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 gap-2">
        <Input
          readOnly
          value={url}
          aria-label={tsh.link}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 text-muted-foreground"
        />
        <Button ref={button} type="button" variant="outline" onClick={copy}>
          <Icon key={String(copied)} aria-hidden="true" className="pb-fade" />
          {/* Both sets of words take the room of the longer: the field beside it does not move. */}
          <span className="grid text-center *:[grid-area:1/1]">
            <span className={copied ? 'invisible' : 'pb-fade'}>{tsh.copyLink}</span>
            <span className={copied ? 'pb-fade' : 'invisible'}>{tsh.linkCopied}</span>
          </span>
        </Button>
      </div>
      <span role="status" className="sr-only">
        {copied ? tsh.linkCopied : ''}
      </span>
      <FormNotice>{failed ? tsh.copyFailed : ''}</FormNotice>
    </div>
  )
}

function MembersLine({
  space,
  page,
  open,
  onClose,
}: {
  space: SpaceInfo
  page: boolean
  open: boolean
  onClose: () => void
}) {
  const manage = can(space, 'members')
  const members = useMembers(space.id, can(space, 'read') || manage)
  if (!members.data) return null
  // With groups among the members their number is not the number of people.
  const n = members.data.groups.length === 0 ? members.data.members.length : null
  return (
    <p className="pb-fade flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-t pt-3 text-sm text-muted-foreground">
      <Users aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-48">{tsh.members(page, n, open)}</span>
      {manage && (
        <Link
          to={settingsPath('members', space.id)}
          state={{ from: window.location.pathname } satisfies SettingsState}
          {...settingsPreload}
          onClick={onClose}
          className="font-medium text-foreground underline underline-offset-4 touch-hit"
        >
          {tsh.manageMembers}
        </Link>
      )}
    </p>
  )
}
