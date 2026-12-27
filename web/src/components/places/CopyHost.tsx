import { useEffect, useState, type ComponentProps } from 'react'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { tcp } from '@/i18n/copyPages'
import { chunk } from '@/lib/chunk'
import { copying, showCopy, useCopier, useCopyResumes, useCopyRun, useCopyShown } from '@/lib/copyRun'

const CopyDialog = chunk<ComponentProps<typeof import('./CopyDialog').CopyDialog>>(() =>
  import('./CopyDialog').then((m) => ({ default: m.CopyDialog })),
)

// Navigating in the app leaves the copy as it is; signing out and the other place end it.
const nowhere = () => false

// The one window of the copy to the account, whichever entry opened it, and the question before a copy that goes on is
// left.
export function CopyHost() {
  const who = useCopier()
  const shown = useCopyShown()
  const run = useCopyRun()
  const mine = run?.who === who ? run : null
  const running = !!run?.running
  useCopyResumes(who)
  useEffect(() => {
    if (!running) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [running])
  // (It closes with its motion, so it stays once it was opened.)
  const [opened, setOpened] = useState(false)
  if (shown && !opened) setOpened(true)
  if (!who) return null
  return (
    <>
      <LeaveQuestion asks={false} lost={() => (copying() ? tcp.leave : null)} leaves={nowhere} />
      {opened && <CopyDialog who={who} open={shown} run={mine} onUnread={() => showCopy(false)} />}
    </>
  )
}
