import { useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { fileAccept, pictureAccept, type Rule } from '@/lib/attachmentTypes'
import { uploadFiles } from './pageFiles'
import { PictureLinkDialog } from './PictureLinkDialog'

// The two hidden file inputs of the editor, for whatever opens them: pictures and any file; and the dialog that puts in
// a picture by its address, which is offered also where none can be uploaded. The editor keeps its
// selection while a picker is open, so the files go where the cursor was. `inputs` is to be drawn once, anywhere.
//
// Whether pictures are compressed or uploaded as they are is the person's preference, set in their settings, which pasted and dropped pictures follow too: picking one asks nothing about it.
// What opens them. (`pickImage` is missing where no picture may be uploaded, and each where nothing may be added.)
export interface Pickers {
  pickImage?: () => void
  pickFile?: () => void
  linkImage?: () => void
}

export function useFilePickers(editor: Editor | null, rule?: Rule) {
  // Where no picture may be attached, none is offered.
  const pictures = pictureAccept(rule)
  const images = useRef<HTMLInputElement>(null)
  const files = useRef<HTMLInputElement>(null)
  // Counted, so that each opening starts with empty fields.
  const [link, setLink] = useState({ open: false, count: 0 })

  const chosen = (input: HTMLInputElement) => {
    const list = Array.from(input.files ?? [])
    // The same file can be chosen again afterwards.
    input.value = ''
    if (list.length && editor) uploadFiles(editor, list)
  }

  return {
    pickImage: pictures === null ? undefined : () => images.current?.click(),
    pickFile: () => files.current?.click(),
    linkImage: () => setLink((was) => ({ open: true, count: was.count + 1 })),
    inputs: (
      <>
        <input
          ref={images}
          data-slot="picture-input"
          type="file"
          accept={pictures ?? 'image/*'}
          multiple
          hidden
          tabIndex={-1}
          aria-hidden
          onChange={(e) => chosen(e.currentTarget)}
        />
        <input
          ref={files}
          type="file"
          accept={fileAccept(rule) || undefined}
          multiple
          hidden
          tabIndex={-1}
          aria-hidden
          onChange={(e) => chosen(e.currentTarget)}
        />
        {editor && link.count > 0 && (
          <PictureLinkDialog
            key={link.count}
            editor={editor}
            open={link.open}
            onOpenChange={(open) => setLink((was) => ({ ...was, open }))}
          />
        )}
      </>
    ),
  }
}
