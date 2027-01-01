import { useState } from 'react'
import { X } from 'lucide-react'
import { useActiveSpace, useSession } from '@/api/hooks'
import { useOwnMoves, useOwnSpaces } from '@/api/ownMoves'
import type { StartedOwnMoves } from '@/api/types'
import { useOpenSettings } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { longDate } from '@/lib/time'
import { viewAsId } from '@/lib/viewAs'
import { tor } from '@/i18n/ownRepo'
import { MoveList, type ChosenNames } from './MoveList'
import { MoveProgress } from './MoveProgress'
import { useMoveTarget } from './useTarget'

// The day where the person is.
const today = () => new Date().toLocaleDateString('en-CA')
const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

// On Home: the spaces that still have to move to repositories of the person's own, or how far their moves are. The
// server is asked only while a space that is loaded carries a notice or the session says that one of the person's own
// has a day (in an organization only its spaces are loaded), and about moves only when something has a day.
// A session for one organization is refused everything of the account, and asks nothing.
export function OwnMovesCard() {
  const session = useSession().data
  const { id } = useActiveSpace()
  if (session?.mode !== 'accounts' || session.user?.scoped || viewAsId() !== null) return null
  return <Card user={session.user?.id ?? ''} space={id ?? ''} told={session.user?.storageDue} />
}

function Card({ user, space, told }: { user: string; space: string; told?: { required: string } }) {
  const [open, setOpen] = useState<'' | 'list' | 'progress'>('')
  const m = tor.move
  const h = m.home
  const { spaces: loaded } = useActiveSpace()
  const notices = loaded.flatMap((s) => [s.storage?.remote, s.storage?.assetsRemote]).filter((n) => !!n)
  const noticed = notices.length > 0 || !!told
  const spaces = useOwnSpaces({ due: true }, noticed || open !== '')
  const own = spaces.data?.pages[0]?.summary
  const due = noticed || open !== '' ? (own?.due ?? 0) : 0
  const moves = useOwnMoves({}, due > 0 || open !== '')
  const summary = moves.data?.pages[0]?.summary
  const openSettings = useOpenSettings()
  const required = notices.find((n) => n.required !== 'any')?.required ?? told?.required ?? 'any'
  const where = useMoveTarget(open !== '', required)
  const [skipped, setSkipped] = useState<StartedOwnMoves | null>(null)
  const [names, setNames] = useState<ChosenNames>({})
  const named = (more: ChosenNames) => setNames((n) => ({ ...n, ...more }))
  const key = `pb.ownMoves.${user}`
  const failedKey = `pb.ownMoves.${user}.failed`
  const [hidden, setHidden] = useState(() => read(key) === today())
  const [putAway, setPutAway] = useState(() => read(failedKey) ?? '')
  const [now] = useState(() => Date.now())
  const leave = (to: 'connections' | 'sync', of: string) => {
    setOpen('')
    openSettings(to, of)
  }
  // Of a space of the home, not of the organization the tab is in: its connections page asks as the organization.
  const connect = () => leave('connections', spaces.data?.pages[0]?.items[0]?.space.id ?? space)

  const assetsOnly = !!own && !own.deadline && !!own.assetsDeadline
  // The sentence is about the day it names: the nearer of the two.
  const ofNotes = !!own?.deadline && (!own.assetsDeadline || Date.parse(own.deadline) <= Date.parse(own.assetsDeadline))
  const day = ofNotes ? own?.deadline : own?.assetsDeadline
  const active = !!summary && summary.running + summary.waiting > 0
  const failed = summary?.failed ?? 0
  // What was put away stays so until something more fails.
  const failures = `${failed}/${summary?.total ?? 0}`
  const failedShown = failed > 0 && putAway !== failures
  const overdue = (own?.overdue ?? 0) > 0
  // Past its day, a space is read only when that day was the notes'; while theirs is ahead, only attachments stop.
  const notesStay = overdue ? !!own && !(own.deadline && Date.parse(own.deadline) <= now) : !ofNotes
  const kind = active ? 'moving' : due > 0 && !(hidden && !overdue) ? 'due' : failedShown ? 'failed' : ''
  const shown = kind !== '' && (noticed || open !== '')
  const total = summary ? summary.total - summary.cancelled : 0
  const keep = (at: string, value: string) => {
    try {
      localStorage.setItem(at, value)
    } catch {
      // Storage blocked: put away until the page is left.
    }
  }
  const hide = () => {
    if (kind === 'due') {
      keep(key, today())
      setHidden(true)
    } else {
      keep(failedKey, failures)
      setPutAway(failures)
    }
  }
  const see = () => (setSkipped(null), setOpen('progress'))
  return (
    <>
      <Reveal open={shown}>
        {shown && (
          <section className="rounded-lg bg-muted/50 px-4 py-3" data-slot="own-moves" data-kind={kind}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-medium">
                  {kind === 'moving' ? h.moving : kind === 'failed' ? h.failed(failed) : h.title(due, assetsOnly)}
                </h2>
                {kind === 'due' && (
                  <p className="text-xs text-muted-foreground">
                    {overdue || !day
                      ? h.overdue(notesStay)
                      : h.left(Math.max(1, Math.ceil((Date.parse(day) - now) / 86_400_000)), longDate(day), !ofNotes)}
                  </p>
                )}
                {kind === 'due' && failedShown && (
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span>{h.failed(failed)}</span>
                    <Button variant="link" size="sm" className="h-auto px-0 text-xs" onClick={see}>
                      {h.view}
                    </Button>
                  </p>
                )}
                {kind === 'moving' && summary && (
                  <div className="mt-1.5 grid gap-1">
                    <ProgressBar done={summary.done} total={total} label={h.moving} />
                    <p className="text-xs text-muted-foreground">
                      {[
                        h.done(summary.done, total),
                        failed ? h.failed(failed) : '',
                        summary.secondsLeft === null ? '' : m.seconds(summary.secondsLeft),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                )}
              </div>
              {((kind === 'due' && !overdue) || kind === 'failed') && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={kind === 'due' ? h.later : h.dismiss}
                  title={kind === 'due' ? h.later : h.dismiss}
                  onClick={hide}
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </div>
            <div className="mt-2 flex justify-end">
              <Button
                variant={kind === 'due' ? 'default' : 'outline'}
                onClick={kind === 'due' ? () => setOpen('list') : see}
              >
                {kind === 'due' ? h.start : h.view}
              </Button>
            </div>
          </section>
        )}
      </Reveal>
      {open === 'list' && (
        <MoveList
          assetsOnly={assetsOnly}
          days={{ notes: !!own?.deadline, assets: !!own?.assetsDeadline }}
          due={due}
          where={where}
          onConnect={connect}
          onStarted={(r, chosen) => (named(chosen), setSkipped(r), setOpen('progress'))}
          onClose={() => setOpen('')}
        />
      )}
      {open === 'progress' && (
        <MoveProgress
          skipped={skipped}
          where={where}
          names={names}
          onNamed={named}
          onConnect={connect}
          onSync={(id) => leave('sync', id)}
          onClose={() => setOpen('')}
        />
      )}
    </>
  )
}
