// What an import of a zip would leave out for its type (docs/api.md, "Which types may be attached"), said before
// anything is sent: the zip's list of files is at its end and is read there.

import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { copyText } from '@/components/drop/clipboard'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { ListEnd, ListSearch } from '@/components/ui/long-list'
import { t } from '@/i18n'
import { allows, anyType, extOf } from '@/lib/fileTypes'
import { classifyFiles } from '@/lib/importFiles'
import { typeWords } from '@/lib/typeWords'
import { zipEntries } from '@/lib/zipList'

/** The files of an entry list that are attachments the rule does not take. */
export function refusedEntries(names: readonly string[], rule: readonly string[]): string[] {
  return names.filter((name) => {
    if (name.endsWith('/') || name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX')) return false
    const ext = extOf(name)
    return ext !== 'md' && ext !== 'markdown' && !allows(rule, ext)
  })
}

const NONE: string[] = []

export function useLeftOut(files: File[], rule: readonly string[] | undefined): string[] {
  const [read, setRead] = useState<{ zip: File; names: string[] } | null>(null)
  const picked = classifyFiles(files)
  const zip = picked.kind === 'zip' && !anyType(rule) ? picked.file : null
  useEffect(() => {
    if (!zip) return
    let gone = false
    // A zip that cannot be read here is for the server to say something about.
    void zipEntries(zip)
      .catch(() => null)
      .then((entries) => {
        if (!gone) setRead({ zip, names: (entries ?? []).map((e) => e.name) })
      })
    return () => {
      gone = true
    }
  }, [zip])
  return zip && read?.zip === zip ? refusedEntries(read.names, rule!) : NONE
}

/** "18 .docx, 4 .xlsx, 1 .zip": the most common types first. */
function counted(names: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(extOf(name), (counts.get(extOf(name)) ?? 0) + 1)
  return [...counts]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([ext, n]) => t.import.leftOut.some(n, ext))
    .join(t.files.types.sep)
}

const STEP = 100
const SEARCHED_FROM = 20

export function LeftOut({
  names,
  rule,
  mayChange,
}: {
  names: string[]
  rule: readonly string[]
  // Whether the person can change the types that are allowed.
  mayChange: boolean
}) {
  const words = t.import.leftOut
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(STEP)
  const [copied, setCopied] = useState(false)
  const q = search.trim().toLowerCase()
  const found = q ? names.filter((n) => n.toLowerCase().includes(q)) : names
  return (
    <div className="grid gap-2 rounded-lg border p-4 text-sm" data-slot="left-out">
      <h3 className="font-medium">{words.title(names.length)}</h3>
      <p className="text-muted-foreground [overflow-wrap:anywhere]">{words.text(typeWords(rule), counted(names))}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          {words.show}
        </Button>
        {mayChange && (
          <Button
            variant="ghost"
            size="sm"
            render={<Link to="/admin/settings?category=attachments" />}
            nativeButton={false}
          >
            {words.change}
          </Button>
        )}
      </div>
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            setSearch('')
            setShown(STEP)
            setCopied(false)
          }
        }}
        title={words.dialog}
        footer={
          <>
            <CopyButton
              variant="outline"
              copied={copied}
              words={{ copy: words.copy, copied: words.copied }}
              onClick={() => void copyText(names.join('\n')).then(setCopied)}
            />
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t.common.close}
            </Button>
          </>
        }
      >
        <div className="grid gap-2 pb-1">
          {names.length >= SEARCHED_FROM && <ListSearch value={search} onChange={setSearch} label={words.search} />}
          <ul className="divide-y divide-border/60">
            {found.slice(0, shown).map((n, i) => (
              <li key={`${n}:${i}`} className="py-1.5 break-all">
                {n}
              </li>
            ))}
          </ul>
          <ListEnd
            none={found.length === 0}
            next={Math.min(STEP, found.length - shown)}
            onMore={() => setShown((n) => n + STEP)}
          />
        </div>
      </ResponsiveDialog>
    </div>
  )
}
