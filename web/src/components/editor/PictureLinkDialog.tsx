import { useState } from 'react'
import type { Editor } from '@tiptap/core'
import { Field } from '@/components/auth/Field'
import { FormDialog } from '@/components/people/FormDialog'
import { t } from '@/i18n'
import { pictureAddress } from '@/lib/pictureAddress'
import { closeGroup } from './closeGroup'
import { insertPicture } from './pageFiles'

// A picture by its address: nothing is uploaded, the page keeps the address as it is typed.
export function PictureLinkDialog({
  editor,
  open,
  onOpenChange,
}: {
  editor: Editor
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [address, setAddress] = useState('')
  const [alt, setAlt] = useState('')
  const [why, setWhy] = useState<'empty' | 'refused' | null>(null)
  const submit = () => {
    const read = pictureAddress(address)
    if (read.why) return setWhy(read.why)
    onOpenChange(false)
    // A step of Undo of its own.
    editor.chain().command(closeGroup).run()
    insertPicture(editor, read.value, alt.trim())
  }
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.files.linkTitle}
      cancel={t.files.linkCancel}
      submit={t.files.linkInsert}
      busy={false}
      onSubmit={submit}
      error=""
      slot="picture-link"
      // Back to the text, where the picture is.
      finalFocus={() => editor.view.dom}
    >
      <Field
        label={t.files.addressLabel}
        requiredMark
        autoFocus
        value={address}
        onChange={(e) => {
          setWhy(null)
          setAddress(e.target.value)
        }}
        error={why === 'empty' ? t.files.linkAddressNeeded : why ? t.files.addressRefused : undefined}
        placeholder="https://"
        inputMode="url"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <Field
        label={t.files.descriptionLabel}
        value={alt}
        onChange={(e) => setAlt(e.target.value)}
        placeholder={t.files.linkOptional}
      />
    </FormDialog>
  )
}
