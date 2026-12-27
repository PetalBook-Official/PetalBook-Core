import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useCreateLocalSpace, useSession } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { useFaultInView } from '@/lib/faultInView'
import { hasFolders } from '@/lib/localSpaces'
import { useTold } from '@/lib/kept'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { t } from '@/i18n'
import { useToldByToast } from './useSpaceState'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { Reveal } from '@/components/ui/motion'

// Makes a space on this computer (the engine of several spaces): a name, and either a new folder in the engine's own
// folder or an existing folder of the person's. Mounted only while open, so the form starts empty each time.
export function NewLocalSpaceDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (space: SpaceInfo) => void
}) {
  // What the form holds that closing would lose, and whether the space is being made.
  const entered = useRef(false)
  const making = useRef(false)
  const { ask, question } = useQuestion(open)
  const close = async () => {
    if (making.current || (entered.current && !(await ask(t.spaces.discardNew)))) return
    onOpenChange(false)
  }
  return (
    <Dialog
      open={open}
      asks={() => making.current || entered.current}
      onOpenChange={(o) => (o ? onOpenChange(true) : void close())}
    >
      {question}
      {open && (
        <NewLocalSpaceForm
          entered={entered}
          making={making}
          onCancel={() => void close()}
          onClose={() => onOpenChange(false)}
          onCreated={onCreated}
        />
      )}
    </Dialog>
  )
}

function NewLocalSpaceForm({
  entered,
  making,
  onCancel,
  onClose,
  onCreated,
}: {
  entered: RefObject<boolean>
  making: RefObject<boolean>
  onCancel: () => void
  onClose: () => void
  onCreated: (space: SpaceInfo) => void
}) {
  const create = useCreateLocalSpace()
  const folders = hasFolders(useSession().data)
  const [name, setName] = useState('')
  const [adopt, setAdopt] = useState(false)
  const [path, setPath] = useState('')
  const [inbox, setInbox] = useState('')
  const [fieldError, setFieldError] = useState<{ name?: string; path?: string }>({})
  const form = useRef<HTMLFormElement>(null)
  useFaultInView(form, fieldError)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useTold(entered, name !== '' || path !== '' || inbox !== '')
  useTold(making, busy)
  const { gone, told } = useToldByToast()
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => nameInput.current?.select(), [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    const folder = path.trim()
    const problems: typeof fieldError = {}
    // With a folder the name may be left out: the folder's own name is used.
    if ((trimmed === '' && !(adopt && folder !== '')) || Array.from(trimmed).length > 80)
      problems.name = t.spaces.nameInvalid
    if (adopt && folder === '') problems.path = t.spaces.pathRequired
    setFieldError(problems)
    if (Object.keys(problems).length > 0) return
    setBusy(true)
    setError('')
    try {
      const wantedInbox = inbox.trim()
      const space = await create.mutateAsync({
        ...(trimmed ? { name: trimmed } : {}),
        // A new space is named in the language of the page; an existing folder keeps its own unless one is given.
        ...(wantedInbox ? { inbox: wantedInbox } : adopt ? {} : { inbox: t.inbox.folderName }),
        ...(adopt ? { path: folder } : {}),
      })
      // The person has gone to another space meanwhile: they stay there.
      if (gone.current) return void toast.success(t.spaces.made(space.name))
      onCreated(space)
      onClose()
    } catch (err) {
      if (told(err, t.spaces.new)) return
      setBusy(false)
      if (err instanceof ApiError && err.code === 'exists') setFieldError({ path: t.spaces.pathTaken })
      else if (err instanceof ApiError && err.code === 'invalid' && adopt) setFieldError({ path: err.message })
      else setError(err instanceof ApiError ? err.message : t.spaces.failed)
    }
  }

  return (
    // Not all of it fits over a keyboard: the fields scroll, and the buttons stay in view.
    <DialogContent scroll className="flex flex-col overflow-hidden">
      <form
        ref={form}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4"
        onSubmit={(e) => void submit(e)}
        noValidate
      >
        <DialogHeader>
          <DialogTitle>{t.spaces.newTitle}</DialogTitle>
          <DialogDescription>{folders ? t.spaces.localNameHelp : t.spaces.newNameHelp}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field
            label={t.spaces.nameLabel}
            inputRef={nameInput}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fieldError.name}
            autoFocus
            autoComplete="off"
          />
          {folders && (
            <>
              <label className={`${CHECK_LABEL} min-h-10 cursor-pointer gap-x-2 text-sm pointer-coarse:min-h-11`}>
                <Checkbox className={CHECK_LINE} checked={adopt} onChange={(e) => setAdopt(e.target.checked)} />
                <span className="min-w-0">
                  <span className="block font-medium">{t.spaces.useFolder}</span>
                  <span className="block text-xs text-muted-foreground">{t.spaces.useFolderHelp}</span>
                </span>
              </label>
              <Reveal open={adopt}>
                <Field
                  label={t.spaces.pathLabel}
                  help={t.spaces.pathHelp}
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  error={fieldError.path}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  inputMode="url"
                />
              </Reveal>
            </>
          )}
          <Field
            label={t.spaces.inboxLabel}
            help={t.spaces.inboxHelp}
            value={inbox}
            onChange={(e) => setInbox(e.target.value)}
            autoComplete="off"
          />
        </DialogBody>
        {/* Not among the fields, where it could be out of view under the button that was pressed. */}
        <Reveal open={!!error}>
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        </Reveal>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {t.spaces.cancel}
          </Button>
          <Button type="submit" busy={busy && t.spaces.create}>
            {t.spaces.create}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
