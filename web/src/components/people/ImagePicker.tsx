import { useEffect, useId, useState, type ReactNode } from 'react'
import { ImagePlus } from 'lucide-react'
import { FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { useToldByToast } from '@/components/layout/useSpaceState'
import { IMAGE_ACCEPT, imageProblem } from '@/lib/imageCheck'
import { cn } from 'cn'
import { Reveal } from '@/components/ui/motion'

export interface ImagePickerWords {
  choose: string
  change: string
  accept: string
  previewTitle: string
  previewAlt: string
  useThis: string
  cancel: string
  saving: string
}

// Choosing an image for a picture or a logo: a button that opens the file chooser, the checks of the file before it
// goes (type, 1 MB: lib/imageCheck), a preview of what the server's center crop will make of it (`object-fit: cover`
// in a circle or a rounded square), and "use it" / "cancel". `send` does the upload and throws its words on a refusal;
// they are shown as they are. `extra` is more buttons of the same row (GitHub, remove).
export function ImagePicker({
  words,
  round,
  has,
  send,
  extra,
  row,
  disabled = false,
  lost,
  terse = false,
}: {
  words: ImagePickerWords
  round: boolean
  has: boolean
  send: (file: File) => Promise<void>
  extra?: ReactNode
  // Instead of the button and `extra`: what opens the chooser is the caller's own (the avatar itself), given a way to
  // open it and whether the picker is busy.
  row?: (open: () => void, busy: boolean) => ReactNode
  disabled?: boolean
  // What heads a refusal that comes after the picker is gone (the button's words without it).
  lost?: string
  // Without the line that says which files are taken: a file that is not is refused in words of its own.
  terse?: boolean
}) {
  const id = useId()
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const { told } = useToldByToast()
  // The preview's address lives while the chosen file does.
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.url)), [picked])

  const choose = (file: File | undefined) => {
    setProblem('')
    if (!file) return
    const bad = imageProblem(file)
    if (bad) return (setPicked(null), setProblem(bad))
    setPicked({ file, url: URL.createObjectURL(file) })
  }
  const submit = async () => {
    if (!picked || busy) return
    setBusy(true)
    setProblem('')
    try {
      await send(picked.file)
      setPicked(null)
    } catch (e) {
      if (told(e, lost ?? (has ? words.change : words.choose))) return
      setProblem(e instanceof Error ? e.message : '')
    }
    setBusy(false)
  }
  const open = () => document.getElementById(id)?.click()
  return (
    <div className="grid grid-cols-1 gap-3" data-slot="image-picker">
      <div className={cn('flex flex-wrap gap-2', row && 'items-center gap-3')}>
        <input
          id={id}
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label={has ? words.change : words.choose}
          onChange={(e) => {
            choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {row ? (
          row(open, busy)
        ) : (
          <>
            <Button type="button" variant="outline" disabled={disabled || busy} onClick={open}>
              <ImagePlus aria-hidden="true" />
              {has ? words.change : words.choose}
            </Button>
            {extra}
          </>
        )}
      </div>
      {!terse && <p className="text-xs text-muted-foreground">{words.accept}</p>}
      <Reveal open={!!picked}>
        {picked && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3" data-slot="image-preview">
            <img
              src={picked.url}
              alt={words.previewAlt}
              className={cn('size-24 shrink-0 bg-muted object-cover', round ? 'rounded-full' : 'rounded-xl')}
            />
            <div className="grid min-w-0 flex-1 gap-2">
              <p className="text-xs text-muted-foreground">{words.previewTitle}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" busy={busy && words.saving} onClick={() => void submit()}>
                  {words.useThis}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setPicked(null)}>
                  {words.cancel}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Reveal>
      <Reveal open={!!problem}>
        <FormMessage>{problem}</FormMessage>
      </Reveal>
    </div>
  )
}
