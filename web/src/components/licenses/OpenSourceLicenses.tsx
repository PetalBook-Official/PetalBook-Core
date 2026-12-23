import { useId, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Arrive, Reveal } from '@/components/ui/motion'
import { tl } from '@/i18n/licenses'

// The copyright lines and license texts of what the app is made of. The build writes the file (dev/licenses.ts); it is
// read when the dialog opens and not before.

interface Entry {
  name: string
  version: string
  license: string | null
  text: string | null
  within?: string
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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent scroll className="sm:max-w-xl" data-slot="licenses-dialog" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="pr-8">{tl.title}</DialogTitle>
          <DialogDescription>{tl.description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <List />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function List() {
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
  if (list.isError && !list.isFetching) {
    return (
      <div role="alert" className="grid justify-items-start gap-2 pb-fade">
        <p>{tl.failed}</p>
        <Button variant="outline" className="touch-hit" onClick={() => void list.refetch()}>
          {tl.retry}
        </Button>
      </div>
    )
  }
  return (
    <Arrive waiting={!list.data && <p className="text-muted-foreground">{tl.loading}</p>}>
      <ul className="grid grid-cols-[minmax(0,1fr)]">
        {list.data?.map((e) => (
          <Row key={`${e.name}@${e.version}`} entry={e} />
        ))}
      </ul>
    </Arrive>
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
          {entry.license ?? tl.unlisted}
        </span>
      </button>
      <div id={id}>
        <Reveal open={open}>
          {entry.text ? (
            <pre className="mb-2 ml-6 rounded-md bg-muted/50 p-3 font-mono text-xs break-words whitespace-pre-wrap">
              {entry.text}
            </pre>
          ) : (
            <p className="mb-2 ml-6 text-xs text-muted-foreground">
              {tl.missing} {entry.within && tl.within(entry.within)}
            </p>
          )}
        </Reveal>
      </div>
    </li>
  )
}
