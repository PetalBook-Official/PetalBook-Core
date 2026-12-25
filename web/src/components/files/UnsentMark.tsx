import { useEffect, useState, useSyncExternalStore } from 'react'
import { CloudUpload, FilePlus2, FolderInput, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react'
import { onUnsent, unsentMark, type Unsent } from '@/editor/unsentTexts'
import { motionOk, MS } from '@/lib/motion'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'

const QUIET = 'text-muted-foreground'
const WARNING = 'text-warning-text'
const { marks } = tk
const LOOKS: Record<Unsent, { icon: LucideIcon; tone: string; words: string; help: string }> = {
  waiting: { icon: CloudUpload, tone: QUIET, words: t.unsent.waiting, help: t.unsent.waitingHelp },
  attention: { icon: TriangleAlert, tone: WARNING, words: t.unsent.attention, help: t.unsent.attentionHelp },
  // Of a space an app keeps on the device.
  new: { icon: FilePlus2, tone: QUIET, words: marks.new, help: marks.newHelp },
  moved: { icon: FolderInput, tone: QUIET, words: marks.moved, help: marks.movedHelp },
  deleted: { icon: Trash2, tone: QUIET, words: marks.deleted, help: marks.deletedHelp },
  held: { icon: TriangleAlert, tone: WARNING, words: marks.held, help: marks.heldHelp },
}

// The mark of a page with text on this device that the server does not have (editor/unsentTexts): the state, not a
// button. As high as the marks beside it. Its words stand beside the icon where the list is wide, and not at all with
// `short`; the icon says them to a screen reader and under the pointer. It keeps its last look while it fades out.
export function UnsentMark({ space, page, short = false }: { space: string; page: string; short?: boolean }) {
  const now = useSyncExternalStore(onUnsent, () => unsentMark(space, page))
  const [shown, setShown] = useState(now)
  if (now && now !== shown) setShown(now)
  return shown ? <Mark kind={now ?? shown} leaving={!now} short={short} onGone={setShown} /> : null
}

function Mark({
  kind,
  leaving,
  short,
  onGone,
}: {
  kind: Unsent
  leaving: boolean
  short: boolean
  onGone: (none: undefined) => void
}) {
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => onGone(undefined), motionOk() ? MS.fast : 0)
    return () => clearTimeout(timer)
  }, [leaving, onGone])
  const { icon: Icon, tone, words, help } = LOOKS[kind]
  return (
    <span
      data-slot="unsent-mark"
      data-kind={kind}
      role="img"
      aria-label={help}
      aria-hidden={leaving || undefined}
      title={help}
      className={`inline-flex shrink-0 items-center gap-1 text-xs/4 transition-opacity duration-fast motion-reduce:transition-none starting:opacity-0 ${tone} ${leaving ? 'opacity-0' : ''}`}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {!short && <span className="hidden @xl:inline">{words}</span>}
    </span>
  )
}
