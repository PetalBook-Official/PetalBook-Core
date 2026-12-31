import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Swap } from '@/components/ui/motion'
import type { ConflictInfo } from '@/editor/saveController'
import { t } from '@/i18n'
import { absoluteTime } from '@/lib/time'
import { inPlace } from '@/lib/place'
import { compareFields, compareText, LONG_LINE, rowsOf } from './conflictCompare'
import { ConflictVersion } from './ConflictVersion'

// Two versions of the person's text, or the text and the page file, side by
// side: what differs, or everything when asked. Which two is `info.kind`: against the file (the draft was written on a
// version the file has left) or against another draft (another tab or device).
export function ConflictDialog({
  open,
  onOpenChange,
  info,
  onKeepMine,
  onUseTheirs,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  info: ConflictInfo
  onKeepMine: () => void
  onUseTheirs: () => void
}) {
  const c = inPlace(t.conflict, { ...t.conflict, ...t.local })
  const draft = info.kind === 'draft'
  // Nothing says which text is newer: neither is suggested, since the wrong one would be chosen as easily.
  const unsure = draft || info.unsure === true
  const suggested = unsure ? null : info.older ? 'theirs' : 'mine'
  const header = useRef<HTMLDivElement>(null)
  // An older copy kept in this browser: taking the server's version is the default.
  const when = info.older ? absoluteTime(new Date(info.older.savedAt).toISOString()) : ''
  // Of any copy kept in this browser: when it was written.
  const dated = (heading: string) =>
    info.writtenAt === undefined ? heading : t.fmt.note(heading, absoluteTime(new Date(info.writtenAt).toISOString()))
  // The full text is asked for one conflict at a time: another one starts folded.
  const [fullFor, setFullFor] = useState<ConflictInfo | null>(null)
  const full = fullFor === info
  const fields = useMemo(() => compareFields(info), [info])
  const ops = useMemo(() => compareText(info), [info])
  const sameText = ops.every((op) => op.type === 'eq')
  // The comparison by line passes over a last line break, which is then all that differs.
  const endOnly = sameText && info.theirs.body !== (info.mine.body ?? '')
  const sameFields = fields.filter((f) => !f.differs && f.mine)
  // A source that neither copy has is not a field of this page.
  const shownFields = fields.filter((f) => (full ? f.key !== 'source' || f.mine || f.theirs : f.differs))
  const rows = useMemo(
    () => (sameText && !full ? undefined : { mine: rowsOf(ops, 'mine', full), theirs: rowsOf(ops, 'theirs', full) }),
    [ops, sameText, full],
  )
  const folds =
    sameFields.length > 0 ||
    (sameText ? ops.length > 0 : rowsOf(ops, 'mine', false).some((r) => r.kind === 'gap')) ||
    ops.some((op) => op.type === 'eq' && op.text.length > LONG_LINE)
  const notes = [
    !full && sameText && !endOnly && !fields.some((f) => f.differs) && c.nothingDiffers,
    !full && sameFields.length > 0 && c.sameFields(t.fmt.list(sameFields.map((f) => f.label))),
    !full && sameText && !endOnly && ops.length > 0 && c.sameText,
    endOnly && c.endOnly,
    !sameText && c.marked,
  ].filter(Boolean)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-4xl"
        scroll
        showCloseButton={false}
        // The dialog itself, not its first button: it opens while somebody types, and Enter must not choose for them.
        initialFocus={() => header.current?.closest<HTMLElement>('[role="dialog"]') ?? true}
      >
        <DialogHeader ref={header}>
          <DialogTitle>
            {info.older ? c.olderTitle : draft ? c.draftTitle : info.gone ? c.goneTitle : c.title}
          </DialogTitle>
          <DialogDescription>
            {info.older
              ? c.olderDescription(when)
              : draft
                ? c.draftDescription
                : info.gone
                  ? c.goneDescription
                  : c.description}
            {unsure && <span className="mt-1 block">{c.unsure}</span>}
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 items-center gap-3">
          <div className="min-w-0 flex-1 text-xs text-muted-foreground">
            {notes.map((note) => (
              <p key={String(note)} className="line-clamp-2 break-words">
                {note}
              </p>
            ))}
          </div>
          {folds && (
            <Button type="button" variant="outline" size="sm" onClick={() => setFullFor(full ? null : info)}>
              {full ? c.showDifferences : c.showAll}
            </Button>
          )}
        </div>
        <DialogBody>
          <Swap on={full ? 'all' : 'differences'}>
            <div className="grid gap-3 md:grid-cols-2">
              <ConflictVersion
                side="mine"
                heading={info.older ? c.olderMine(when) : dated(draft ? c.draftMine : c.mine)}
                fields={shownFields}
                rows={rows?.mine}
              />
              <ConflictVersion
                side="theirs"
                heading={info.older ? c.olderTheirs : draft ? c.draftTheirs : c.theirs}
                fields={shownFields}
                rows={rows?.theirs}
              />
            </div>
          </Swap>
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant={suggested === 'theirs' ? 'default' : 'outline'}
            onClick={onUseTheirs}
            title={draft ? c.draftUseTheirsHint : c.useTheirsHint}
          >
            {draft ? c.draftUseTheirs : c.useTheirs}
          </Button>
          <Button
            type="button"
            variant={suggested === 'mine' ? 'default' : 'outline'}
            onClick={onKeepMine}
            title={info.older ? c.olderKeepMineHint : draft ? c.draftKeepMineHint : c.keepMineHint}
          >
            {info.older ? c.olderKeepMine : draft ? c.draftKeepMine : c.keepMine}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
