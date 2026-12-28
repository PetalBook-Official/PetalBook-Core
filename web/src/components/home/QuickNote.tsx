import { tzOffset } from '@/lib/templates'
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { useCreatePage, useSession } from '@/api/hooks'
import { FormMessage } from '@/components/auth/Field'
import { shortcutText } from '@/components/editor/shortcuts'
import { Button } from '@/components/ui/button'
import { ClearText } from '@/components/ui/clear-text'
import { Textarea } from '@/components/ui/textarea'
import {
  captureKey,
  loadCapture,
  noteBody,
  saveCapture,
  savingNote,
  useCaptureTaken,
  useCaptureWritten,
} from '@/lib/capture'
import { th } from '@/i18n/home'

// A note written right on the home page: it goes to the space's inbox, as the quick note box does (and shares the
// text that was kept unsaved with it). Written, the box is empty again and the inbox below reads itself again.
export function QuickNote({ space, inbox }: { space: string; inbox: string }) {
  const user = useSession().data?.user?.id
  const key = captureKey(user, space)
  const [text, setText] = useState(() => loadCapture(key))
  const [error, setError] = useState('')
  const create = useCreatePage()
  const field = useRef<HTMLTextAreaElement>(null)
  const body = noteBody(text)

  useCaptureTaken(key, text, () => setText(''))
  useCaptureWritten(key, setText)
  const change = (value: string) => {
    setText(value)
    saveCapture(key, value)
  }
  const save = async () => {
    if (body === null || create.isPending) return
    setError('')
    try {
      await savingNote(key, async () => {
        await create.mutateAsync({ folder: inbox, body, tz: tzOffset(), note: key })
        saveCapture(key, '')
      })
      setText('')
      toast.success(th.quick.saved)
    } catch (e) {
      setError(`${th.quick.failed}${e instanceof Error && e.message ? `: ${e.message}` : ''}`)
    }
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void save()
    }
  }
  return (
    <form
      className="grid gap-2"
      data-slot="home-quick-note"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void save()
      }}
    >
      <Textarea
        ref={field}
        data-kept
        value={text}
        readOnly={create.isPending}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={th.quick.placeholder}
        aria-label={th.quick.label}
        className="max-h-[40dvh] min-h-20 resize-none overflow-y-auto"
      />
      <FormMessage>{error}</FormMessage>
      <div className="flex items-center gap-2">
        <span className="hidden text-xs text-muted-foreground @xl:inline">
          {th.quick.hint(shortcutText('Mod-Enter'))}
        </span>
        {/* On a phone its picture is on the edge of the field above. */}
        <ClearText
          value={text}
          onChange={change}
          field={field}
          disabled={create.isPending}
          className="max-md:-ml-2.5"
        />
        <Button
          type="submit"
          size="sm"
          className="ml-auto"
          busy={create.isPending && th.quick.saving}
          disabled={body === null}
        >
          {th.quick.save}
        </Button>
      </div>
    </form>
  )
}
