import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ImagePlus } from 'lucide-react'
import { FormMessage } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { IMAGE_ACCEPT, imageProblem } from '@/lib/imageCheck'
import { cn } from 'cn'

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
// goes (type, 1 MB: lib/imageCheck), a preview of what the server's centre crop will make of it (`object-fit: cover`
// in a circle or a rounded square), and "use it" / "cancel". `send` does the upload and throws its words on a refusal;
// they are shown as they are. `extra` is more buttons of the same row (GitHub, remove).
export function ImagePicker({
  words,
  round,
  has,
  send,
  extra,
  disabled = false,
}: {
  words: ImagePickerWords
  round: boolean
  has: boolean
  send: (file: File) => Promise<void>
  extra?: ReactNode
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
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
      setProblem(e instanceof Error ? e.message : '')
    }
    setBusy(false)
  }
  const big = 'h-11 lg:h-8'
  return (
    <div className="grid gap-3" data-slot="image-picker">
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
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
        <Button
          type="button"
          variant="outline"
          className={big}
          disabled={disabled || busy}
          onClick={() => input.current?.click()}
        >
          <ImagePlus aria-hidden="true" />
          {has ? words.change : words.choose}
        </Button>
        {extra}
      </div>
      <p className="text-xs text-muted-foreground">{words.accept}</p>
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
              <Button type="button" className={big} disabled={busy} onClick={() => void submit()}>
                {busy ? words.saving : words.useThis}
              </Button>
              <Button type="button" variant="outline" className={big} disabled={busy} onClick={() => setPicked(null)}>
                {words.cancel}
              </Button>
            </div>
          </div>
        </div>
      )}
      <FormMessage>{problem}</FormMessage>
    </div>
  )
}
