import { useRef, useState, type ChangeEvent } from 'react'
import { ImageUp } from 'lucide-react'
import { cn } from 'cn'
import { fileUrl } from '@/api/client'
import type { UploadedAsset } from '@/api/types'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { formatBytes } from '@/lib/bytes'
import { failureText } from '@/lib/failure'
import { browserCodec, type ImageCodec } from '@/lib/imageCompress'
import { preparePicture } from '@/lib/preparePicture'
import { isHeic, notAdded, pictureAccept, sentName, type Rule } from '@/lib/attachmentTypes'
import { allows, extOf } from '@/lib/fileTypes'
import { allowedByRefusal } from '@/lib/refusedTypes'
import { getUploadOriginal } from '@/lib/uploadPrefs'
import { t } from '@/i18n'
import type { PageImage } from './cover'
import { isImageFile } from './pageFiles'
import { Reveal, Rows } from '@/components/ui/motion'

// Choosing a page's cover: an image uploaded now (prepared as the editor prepares a picture: recompressed unless the
// person uploads originals, and within the server's limit), or one of the pictures already in the page; or no cover.
// A dialog on a computer, a sheet on a phone. What is chosen is saved by `choose`, which throws when it cannot.
export function CoverDialog({
  open,
  onOpenChange,
  space,
  current,
  hasCover,
  images,
  upload,
  getMaxUpload,
  rule,
  onTypesRefused,
  choose,
  codec = browserCodec,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: string
  // The file the cover is now (its path from the root), or '' when there is none or it is from elsewhere.
  current: string
  // Whether the page has a cover now (one from elsewhere too), so it can be removed.
  hasCover: boolean
  images: PageImage[]
  upload: (file: Blob, name: string) => Promise<UploadedAsset>
  getMaxUpload: () => number | undefined
  // The space's rule on types, and what a refusal of the server's does with it.
  rule?: Rule
  onTypesRefused?: (allowed: string[]) => void
  choose: (address: string) => Promise<void>
  codec?: ImageCodec
}) {
  const input = useRef<HTMLInputElement>(null)
  // Where no picture may be attached, none is offered for upload.
  const accept = pictureAccept(rule)
  const [busy, setBusy] = useState<'upload' | 'save' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const change = (next: boolean) => {
    if (busy && !next) return
    if (!next) setError(null)
    onOpenChange(next)
  }

  const save = async (address: string) => {
    setBusy(address === '' ? 'remove' : 'save')
    setError(null)
    try {
      await choose(address)
      setBusy(null)
      onOpenChange(false)
    } catch (e) {
      setBusy(null)
      setError(t.fmt.labeled(t.cover.saveFailed, failureText(e)))
    }
  }

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // The same file can be chosen again after a failure.
    e.target.value = ''
    if (!file) return
    setError(null)
    if (!isImageFile(file) && !isHeic(file)) {
      setError(t.cover.notImage(file.name))
      return
    }
    // (A cover is shown, so a HEIC picture is always made a JPEG.)
    const sent = sentName(file, { asPicture: true, original: false, rule })
    if (!allows(rule, extOf(sent))) {
      setError(notAdded([{ name: file.name, sent }], rule))
      return
    }
    const max = getMaxUpload()
    if (max !== undefined && file.size > max) {
      setError(t.files.tooLarge(file.name, formatBytes(file.size), formatBytes(max)))
      return
    }
    setBusy('upload')
    let asset: UploadedAsset
    try {
      const prepared = await preparePicture(file, codec, { original: getUploadOriginal(), rule })
      if (!prepared) {
        setBusy(null)
        setError(t.files.types.heic)
        return
      }
      asset = await upload(prepared.blob, prepared.name)
    } catch (err) {
      setBusy(null)
      const allowed = allowedByRefusal(err)
      if (allowed) onTypesRefused?.(allowed)
      setError(allowed ? failureText(err) : t.files.failed(file.name, failureText(err)))
      return
    }
    await save(asset.path)
  }

  return (
    <ResponsiveDialog
      open={open}
      busy={busy !== null}
      onOpenChange={change}
      title={t.cover.title}
      description={t.cover.description}
      footer={
        <>
          {hasCover && (
            <Button
              variant="outline"
              busy={busy === 'remove' && t.cover.removeCover}
              disabled={busy !== null}
              onClick={() => void save('')}
            >
              {t.cover.removeCover}
            </Button>
          )}
          <Button variant="outline" disabled={busy !== null} onClick={() => change(false)}>
            {t.common.close}
          </Button>
        </>
      }
    >
      <div data-slot="cover-dialog" className="flex flex-col gap-4 pb-1">
        {accept !== null && (
          <>
            <input
              ref={input}
              type="file"
              accept={accept}
              hidden
              data-slot="cover-upload-input"
              onChange={(e) => void onFile(e)}
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => input.current?.click()}
              className="flex min-h-20 w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-4 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
            >
              <ImageUp className="size-5" aria-hidden />
              <span className="font-medium text-foreground">
                {busy === 'upload' ? t.cover.uploading : t.cover.upload}
              </span>
            </button>
          </>
        )}
        <Reveal open={!!error}>
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        </Reveal>
        <Reveal open={busy === 'save' || busy === 'remove'}>
          <p role="status" className="text-sm text-muted-foreground">
            {t.cover.saving}
          </p>
        </Reveal>
        <section aria-labelledby="cover-from-page" className="flex flex-col gap-2">
          <h3 id="cover-from-page" className="text-sm font-medium">
            {t.cover.fromPage}
          </h3>
          {images.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.cover.noImages}</p>
          ) : (
            <Rows className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {images.map((img) => {
                const name = img.alt || img.path.slice(img.path.lastIndexOf('/') + 1)
                const chosen = img.path === current
                return (
                  <li key={img.path} className="min-w-0">
                    <button
                      type="button"
                      aria-label={t.cover.use(name)}
                      aria-pressed={chosen}
                      title={chosen ? t.cover.current : name}
                      disabled={busy !== null}
                      onClick={() => void save(img.address)}
                      className={cn(
                        'block aspect-[2/1] w-full overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60',
                        chosen && 'ring-2 ring-primary',
                      )}
                    >
                      <img
                        src={fileUrl(space, img.path)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="size-full object-cover"
                      />
                    </button>
                  </li>
                )
              })}
            </Rows>
          )}
        </section>
      </div>
    </ResponsiveDialog>
  )
}
