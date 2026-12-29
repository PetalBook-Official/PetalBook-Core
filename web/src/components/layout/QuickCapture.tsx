import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useNavigate } from 'react-router'
import { ImagePlus, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { tzOffset } from '@/lib/templates'
import { invalidateListings, useActiveSpace, useCreatePage, useSession, useSpaceApi, useUrls } from '@/api/hooks'
import type { Page } from '@/api/types'
import { canWrite } from '@/lib/permissions'
import { FormMessage } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ClearText } from '@/components/ui/clear-text'
import { useQuestion } from '@/components/ui/question'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { captureKey, loadCapture, noteBody, saveCapture, savingNote, useCaptureTaken } from '@/lib/capture'
import { clipboardMeansFiles, imageMarkdown, isImageFile } from '@/lib/imageFiles'
import { useMaxUpload } from '@/components/editor/useMaxUpload'
import { isHeic, noneCanBeDropped, notAdded, pictureAccept, sentName } from '@/lib/attachmentTypes'
import { allows, extOf } from '@/lib/fileTypes'
import { allowedByRefusal, useTypeRule } from '@/lib/refusedTypes'
import { typeWords } from '@/lib/typeWords'
import { formatBytes } from '@/lib/bytes'
import { failureText } from '@/lib/failure'
import { browserCodec, heicToJpeg } from '@/lib/imageCompress'
import { preparePicture } from '@/lib/preparePicture'
import { getUploadOriginal } from '@/lib/uploadPrefs'
import { cn } from '@/lib/utils'
import { shortcutText } from '@/components/editor/shortcuts'
import { t } from '@/i18n'
import { Reveal, Rows } from '@/components/ui/motion'
import { useSpaceState, useToldByToast } from './useSpaceState'

const CaptureContext = createContext<{ open: () => void; available: boolean } | null>(null)

// What the sidebar's button, and New in the bar of a phone, call.
export function useQuickCapture() {
  const ctx = useContext(CaptureContext)
  if (!ctx) throw new Error('useQuickCapture needs a QuickCaptureProvider')
  return ctx
}

// Another dialog (or the phone's sidebar drawer, which is one) is on screen:
// the shortcut must not stack a second one on it.
const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null

// Owns the box and the shortcut for the whole app shell, so the shortcut works from any
// page, the editor included.
export function QuickCaptureProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  // Which opening the form belongs to, until the box has gone: the text is read from storage each time, and closing
  // still has a form to fade out. Of the space it was opened in (useSpaceState): in another the box goes, and the text
  // typed is kept under its own space.
  const [form, setForm, dropForm] = useSpaceState<number>()
  const openings = useRef(0)
  // The spaces a note is on its way in: what was typed for it is still kept, and would be offered to be saved again.
  const sending = useRef(new Set<string>())
  // What had the focus then, and gets it back. The dialog itself looks too late: the text field takes the focus as it is
  // drawn, which is what brings up a phone's keyboard.
  const opener = useRef<HTMLElement | null>(null)
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  // A note is a page, made in the inbox: it needs `write`, and an inbox to go to.
  const available = space !== undefined && !!space.inbox && canWrite(space)

  const show = useCallback(() => {
    if (sending.current.has(id ?? '')) return void toast(t.capture.saving)
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setForm(++openings.current)
    setOpen(true)
  }, [id, setForm])
  const busy = useRef(false)
  const setBusy = useCallback((b: boolean) => {
    busy.current = b
  }, [])
  // The text is kept as it is typed; pictures that were picked are not.
  const pictures = useRef(false)
  const setPictures = useCallback((p: boolean) => {
    pictures.current = p
  }, [])
  // (In another space the box goes, and the question with it.)
  const { ask, question } = useQuestion(open && available && form !== null)
  const close = async () => {
    if (busy.current || (pictures.current && !(await ask(t.capture.discardImages)))) return
    setOpen(false)
  }
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      // Option/Alt+Shift+N: browsers keep the Ctrl/⌘+Shift letters for themselves
      // (developer tools, private windows), and a page cannot take those back.
      if (e.defaultPrevented) return
      if (!available || e.isComposing || !e.altKey || !e.shiftKey || e.metaKey || e.ctrlKey || e.code !== 'KeyN') return
      e.preventDefault()
      if (!dialogOpen()) show()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [available, show])

  const value = useMemo(() => ({ open: show, available }), [show, available])
  return (
    <CaptureContext.Provider value={value}>
      {children}
      <Dialog
        open={open && available && form !== null}
        asks={() => busy.current || pictures.current}
        onOpenChange={(o) => (o ? setOpen(true) : void close())}
        onOpenChangeComplete={(o) => !o && dropForm()}
      >
        {question}
        {form !== null && space && (
          <CaptureForm
            key={form}
            opener={opener}
            space={space.id}
            inbox={space.inbox}
            onClose={() => void close()}
            // A save that ends late does not close a box opened since.
            onDone={() => openings.current === form && setOpen(false)}
            onBusy={setBusy}
            onPictures={setPictures}
            sending={sending}
          />
        )}
      </Dialog>
    </CaptureContext.Provider>
  )
}

interface Picked {
  id: number
  file: File
  url: string
}

interface Outcome {
  page: string
  failed: { name: string; why: string }[]
}

function CaptureForm({
  opener,
  space,
  inbox,
  onClose,
  onDone,
  onBusy,
  onPictures,
  sending,
}: {
  opener: RefObject<HTMLElement | null>
  space: string
  inbox: string
  onClose: () => void
  onDone: () => void
  onBusy: (busy: boolean) => void
  onPictures: (picked: boolean) => void
  sending: RefObject<Set<string>>
}) {
  const user = useSession().data?.user?.id
  const key = captureKey(user, space)
  const [text, setText] = useState(() => loadCapture(key))
  const [error, setError] = useState('')
  const [images, setImages] = useState<Picked[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [dragging, setDragging] = useState(false)
  // HEIC pictures that are still being made JPEGs: the note waits for them.
  const [converting, setConverting] = useState(0)
  const create = useCreatePage()
  const api = useSpaceApi()
  const getMaxUpload = useMaxUpload()
  const types = useTypeRule(space)
  const accept = pictureAccept(types.rule)
  const navigate = useNavigate()
  const urls = useUrls()
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const counter = useRef(0)
  const { gone, told } = useToldByToast()
  const body = noteBody(text)
  // The box cannot be closed while the note is on its way: opened again it
  // would offer the same text to be saved a second time.
  const pending = create.isPending || progress !== null
  useEffect(() => {
    onBusy(pending)
    return () => onBusy(false)
  }, [pending, onBusy])

  // Once the note is made there is nothing of theirs left to lose.
  const unsaved = (images.length > 0 || converting > 0) && outcome === null
  useEffect(() => {
    onPictures(unsaved)
    return () => onPictures(false)
  }, [unsaved, onPictures])

  // The object URLs of the thumbnails are given back when the box goes away.
  const live = useRef<Picked[]>([])
  useEffect(() => {
    live.current = images
  }, [images])
  useEffect(
    () => () => {
      for (const p of live.current) URL.revokeObjectURL(p.url)
    },
    [],
  )

  // The cursor goes to the end of what was left from last time.
  useEffect(() => {
    const el = field.current
    if (el) el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  // (Not while it is being saved here: that empties it itself.)
  useCaptureTaken(key, pending ? '' : text, () => setText(''))
  const change = (value: string) => {
    setText(value)
    // Kept as it is typed: Escape, a click outside or a closed tab loses nothing.
    saveCapture(key, value)
  }

  // Pictures come from a paste, a drop or the file picker. What cannot be shown as a picture, or is over the server's
  // limit, is refused here with the reason, as in the editor.
  const add = (files: File[]) => {
    if (pending) return
    const max = getMaxUpload()
    const rule = types.getTypes()
    const taken: File[] = []
    const heic: File[] = []
    const refused: string[] = []
    const typed: { name: string; sent: string }[] = []
    for (const file of files) {
      // (The note shows its pictures, so a HEIC one is always made a JPEG.)
      const sent = sentName(file, { asPicture: true, original: false, rule })
      if (!isImageFile(file) && !isHeic(file)) refused.push(t.capture.notImage(file.name))
      else if (!allows(rule, extOf(sent))) typed.push({ name: file.name, sent })
      else if (max !== undefined && file.size > max)
        refused.push(t.files.tooLarge(file.name, formatBytes(file.size), formatBytes(max)))
      else (isHeic(file) ? heic : taken).push(file)
    }
    if (typed.length) refused.push(notAdded(typed, rule))
    setError(refused.join(' '))
    pick(taken)
    for (const file of heic) {
      setConverting((n) => n + 1)
      void heicToJpeg(file, browserCodec, !getUploadOriginal())
        .catch(() => null)
        .then((made) => {
          setConverting((n) => n - 1)
          if (made) pick([new File([made.blob], made.name, { type: made.blob.type })])
          else setError(t.files.types.heic)
        })
    }
  }
  const pick = (files: File[]) => {
    if (!files.length) return
    const more = files.map((file) => ({ id: ++counter.current, file, url: URL.createObjectURL(file) }))
    setImages((cur) => [...cur, ...more])
  }
  const remove = (id: number) => {
    setImages((cur) => {
      const gone = cur.find((p) => p.id === id)
      if (gone) URL.revokeObjectURL(gone.url)
      return cur.filter((p) => p.id !== id)
    })
    field.current?.focus()
  }

  const save = async () => {
    if ((body === null && images.length === 0) || pending || converting > 0) return
    setError('')
    let page: Page
    sending.current.add(space)
    try {
      // An untitled page: the text is all there is (docs/design/data-model.md, 3.2).
      page = await savingNote(key, async () => {
        // (Pictures alone are no text that is kept.)
        const note = body === null ? undefined : key
        const made = await create.mutateAsync({ folder: inbox, body: body ?? '', tz: tzOffset(), note })
        // The note exists from here on: the kept text is not offered again.
        saveCapture(key, '')
        return made
      })
    } catch (e) {
      // The box stays open with the text and the pictures.
      if (!told(e, t.capture.failed)) setError(t.fmt.labeled(t.capture.failed, e instanceof Error ? e.message : ''))
      return
    } finally {
      sending.current.delete(space)
    }
    const failed: Outcome['failed'] = []
    const lines: string[] = []
    if (images.length) {
      // Pictures belong to a page, so they go up after it is made, one after another, the way the editor sends them.
      setProgress({ done: 0, total: images.length })
      for (const [i, p] of images.entries()) {
        try {
          const prepared = (await preparePicture(p.file, browserCodec, {
            original: getUploadOriginal(),
            rule: types.getTypes(),
          }))!
          const asset = await api.uploadAsset(page.id, prepared.blob, prepared.name)
          lines.push(imageMarkdown(p.file.name, asset.path))
        } catch (e) {
          const allowed = allowedByRefusal(e)
          if (allowed) types.onTypesRefused(allowed)
          failed.push({ name: p.file.name, why: failureText(e) })
        }
        setProgress({ done: i + 1, total: images.length })
      }
      if (lines.length) {
        try {
          const base = page.body.replace(/\s+$/, '')
          await api.savePage(page.id, {
            baseRev: page.rev,
            meta: page.meta,
            body: `${base}${base ? '\n\n' : ''}${lines.join('\n\n')}\n`,
          })
          await invalidateListings(qc, space)
        } catch (e) {
          // The page is there with its text; none of the pictures is in it.
          const why = failureText(e)
          failed.push(
            ...images
              .filter((p) => !failed.some((f) => f.name === p.file.name))
              .map((p) => ({ name: p.file.name, why })),
          )
        }
      }
      setProgress(null)
    }
    if (failed.length) {
      // The box went with its space: what could not be added is still told.
      if (gone.current) toast.error(failed.map((f) => t.capture.failedImage(f.name, f.why)).join(' '))
      else setOutcome({ page: page.id, failed })
      return
    }
    onDone()
    toast.success(t.capture.saved, { action: { label: t.capture.open, onClick: () => navigate(urls.page(page.id)) } })
  }

  const qc = useQueryClient()

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void save()
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    const data = e.clipboardData
    const files = Array.from(data.files)
    // A picture copied alone is a picture; one that comes with text (copied cells) is the text.
    if (
      !clipboardMeansFiles({
        html: data.getData('text/html'),
        text: data.getData('text/plain'),
        fileCount: files.length,
      })
    )
      return
    e.preventDefault()
    add(files)
  }
  const hasFiles = (e: DragEvent<HTMLElement>) => Array.from(e.dataTransfer.types).includes('Files')

  if (outcome)
    return (
      <DialogContent sheet finalFocus={opener} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.capture.partialTitle}</DialogTitle>
          <DialogDescription>{t.capture.partialHelp}</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-1 text-sm break-words pb-fade" role="alert">
          {outcome.failed.map((f) => (
            <li key={f.name}>{t.capture.failedImage(f.name, f.why)}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => navigate(urls.page(outcome.page))}>
            {t.capture.open}
          </Button>
          <Button type="button" onClick={onDone}>
            {t.capture.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    )

  return (
    <DialogContent
      sheet
      finalFocus={opener}
      className={cn('sm:max-w-md', dragging && 'ring-2 ring-primary')}
      onPaste={onPaste}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        // Nothing of what is dragged may be attached: said instead of "drop it".
        if (noneCanBeDropped(e.dataTransfer.items, types.rule)) {
          e.dataTransfer.dropEffect = 'none'
          setError(t.files.types.cannotDrop(typeWords(types.rule!)))
        } else setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setDragging(false)
        add(Array.from(e.dataTransfer.files))
      }}
    >
      <form
        className="flex min-w-0 flex-col gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void save()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t.capture.title}</DialogTitle>
          <DialogDescription>{dragging ? t.capture.dropImages : t.capture.help}</DialogDescription>
        </DialogHeader>
        <Textarea
          ref={field}
          autoFocus
          data-kept
          value={text}
          // Not while it is being saved: what is typed then would be in neither
          // the page nor the kept text.
          readOnly={pending}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t.capture.placeholder}
          aria-label={t.capture.textLabel}
          // Grows with the text (field-sizing) up to half the screen, then scrolls.
          className="max-h-[50dvh] min-h-24 resize-none overflow-y-auto"
        />
        <Reveal open={images.length > 0}>
          <Rows aria-label={t.capture.imagesLabel} className="flex min-w-0 gap-2 overflow-x-auto py-1 pr-2">
            {images.map((p) => (
              <li key={p.id} className="relative size-20 shrink-0">
                <img src={p.url} alt={p.file.name} className="size-full rounded-md border bg-muted object-cover" />
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => remove(p.id)}
                  aria-label={t.capture.removeImage(p.file.name)}
                  title={t.capture.removeImage(p.file.name)}
                  className="absolute top-0 right-0 flex size-7 items-center justify-center rounded-bl-md bg-background/85 text-foreground outline-none hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 touch-hit"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </Rows>
        </Reveal>
        <Reveal open={!!error}>
          <FormMessage>{error}</FormMessage>
        </Reveal>
        <DialogFooter className="items-center justify-between">
          <div className="flex items-center gap-2">
            {accept !== null && (
              <>
                <input
                  ref={picker}
                  type="file"
                  accept={accept}
                  multiple
                  hidden
                  data-testid="capture-file"
                  onChange={(e) => {
                    add(Array.from(e.target.files ?? []))
                    e.target.value = ''
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  // Its picture on the edge of the field above.
                  className="max-md:-ml-2.5"
                  disabled={pending}
                  onClick={() => picker.current?.click()}
                  aria-label={t.capture.addImage}
                  title={t.capture.addImage}
                >
                  <ImagePlus />
                </Button>
              </>
            )}
            <ClearText icon value={text} onChange={change} field={field} disabled={pending} />
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {t.capture.shortcutHint(shortcutText('Mod-Enter'))}
            </span>
          </div>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t.capture.cancel}
            </Button>
            <Button
              type="submit"
              busy={converting > 0 ? t.capture.preparing : pending && !progress && t.capture.saving}
              disabled={(body === null && images.length === 0) || pending || converting > 0}
            >
              {progress && <Spinner />}
              {progress ? t.capture.uploadingImages(progress.done, progress.total) : t.capture.save}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
