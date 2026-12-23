import { useId, useRef, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Arrive, Reveal } from '@/components/ui/motion'
import { useFinePointer } from '@/hooks/use-fine-pointer'
import { tl } from '@/i18n/licenses'

// The copyright lines and license texts of what the app is made of. The build writes the file (dev/licenses.ts); it is
// read when the dialog opens and not before.

interface Entry {
  name: string
  version: string
  license: string
  text: string
}

const FILE = `${import.meta.env.BASE_URL}third-party-licenses.json`

export function OpenSourceLicenses() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="link"
        size="sm"
        className="h-auto min-h-7 justify-self-start px-0 text-xs text-muted-foreground touch-hit"
        data-slot="licenses-open"
        onClick={() => setOpen(true)}
      >
        {tl.title}
      </Button>
      <LicensesDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

export function LicensesDialog({
  open,
  onOpenChange,
  finalFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Where the focus goes on closing, when what opened the dialog is gone by then.
  finalFocus?: RefObject<HTMLElement | null>
}) {
  const field = useRef<HTMLInputElement>(null)
  // With a mouse the search has the focus; on a touch screen that would open the keyboard unasked, so the dialog has it.
  const fine = useFinePointer()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        scroll
        // One height, so a search that shortens the list does not move the dialog.
        className="h-[min(44rem,calc(100dvh-2rem))] sm:max-w-xl"
        data-slot="licenses-dialog"
        initialFocus={() => (fine ? field.current : (field.current?.closest<HTMLElement>('[role="dialog"]') ?? true))}
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle className="pr-8">{tl.title}</DialogTitle>
          <DialogDescription>{tl.description}</DialogDescription>
        </DialogHeader>
        <List field={field} />
      </DialogContent>
    </Dialog>
  )
}

function List({ field }: { field: RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState('')
  const list = useQuery({
    queryKey: ['third-party-licenses'],
    queryFn: async () => {
      const res = await fetch(FILE)
      if (!res.ok) throw new Error(String(res.status))
      return (await res.json()) as Entry[]
    },
    staleTime: Infinity,
    retry: false,
  })
  const q = text.trim().toLowerCase()
  const found = list.data?.filter((e) => `${e.name}\n${e.license}`.toLowerCase().includes(q))
  return (
    <>
      {/* Above what scrolls, so it stays. */}
      <div role="search" className="relative shrink-0">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={field}
          type="search"
          data-ghost-text=""
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={tl.search}
          aria-label={tl.search}
          className="pl-8"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <DialogBody>
        {list.isError && !list.isFetching ? (
          <div role="alert" className="grid justify-items-start gap-2 pb-fade">
            <p>{tl.failed}</p>
            <Button variant="outline" className="touch-hit" onClick={() => void list.refetch()}>
              {tl.retry}
            </Button>
          </div>
        ) : (
          <Arrive waiting={!list.data && <p className="text-muted-foreground">{tl.loading}</p>}>
            {found?.length === 0 && <p className="text-muted-foreground">{tl.noMatch}</p>}
            <ul className="grid grid-cols-[minmax(0,1fr)]">
              {found?.map((e) => (
                <Row key={`${e.name}@${e.version}`} entry={e} />
              ))}
            </ul>
          </Arrive>
        )}
      </DialogBody>
    </>
  )
}

function Row({ entry }: { entry: Entry }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 rounded-md py-1.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <ChevronRight
          aria-hidden="true"
          className={`size-4 shrink-0 text-muted-foreground transition-transform duration-fast ${open ? 'rotate-90' : ''}`}
        />
        <span className="min-w-0 flex-1 break-words">
          {entry.name} <span className="text-muted-foreground tabular-nums">{entry.version}</span>
        </span>
        <span className="max-w-[40%] shrink-0 text-right text-xs break-words text-muted-foreground">
          {entry.license}
        </span>
      </button>
      <div id={id}>
        <Reveal open={open}>
          <pre className="mb-2 ml-6 rounded-md bg-muted/50 p-3 font-mono text-xs break-words whitespace-pre-wrap">
            {entry.text}
          </pre>
        </Reveal>
      </div>
    </li>
  )
}
