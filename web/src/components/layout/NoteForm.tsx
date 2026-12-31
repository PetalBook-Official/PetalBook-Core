// The form of a note being made: its text, and the files that will be in it. The quick note (QuickCapture) and the box
// of shared content (SharedNote) are both of these.

import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { FileText, X } from 'lucide-react'
import { Textarea } from '@/components/ui/textarea'
import { Rows } from '@/components/ui/motion'

// Ctrl/⌘+Enter saves. It grows with the text (field-sizing) up to half the screen, then scrolls.
export function NoteText({ onSave, ...props }: ComponentProps<typeof Textarea> & { onSave: () => void }) {
  return (
    <Textarea
      data-kept
      onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
          e.preventDefault()
          onSave()
        }
      }}
      {...props}
      className="max-h-[50dvh] min-h-24 resize-none overflow-y-auto"
    />
  )
}

export interface NoteFile {
  key: string
  name: string
  // The address of a small picture of it, where it is one.
  picture?: string
  // Under its name in a row: its size, and what is to be said of it.
  detail?: ReactNode
}

// A picture that cannot be drawn here (HEIC) is shown as a file.
function Thumb({ file, className }: { file: NoteFile; className: string }) {
  const [broken, setBroken] = useState(false)
  if (file.picture && !broken)
    return <img src={file.picture} alt={file.name} onError={() => setBroken(true)} className={className} />
  return (
    <span className={`${className} flex items-center justify-center text-muted-foreground`}>
      <FileText aria-hidden="true" className="size-5" />
    </span>
  )
}

function Remove({ label, disabled, onClick, className }: ComponentProps<'button'> & { label: string }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex items-center justify-center text-foreground outline-none hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 touch-hit ${className}`}
    >
      <X className="size-3.5" />
    </button>
  )
}

interface FilesProps {
  files: NoteFile[]
  label: string
  removeLabel: (name: string) => string
  onRemove: (key: string) => void
  disabled?: boolean
}

// Side by side, for the few files of a quick note.
export function NoteTiles({ files, label, removeLabel, onRemove, disabled }: FilesProps) {
  return (
    <Rows aria-label={label} className="flex min-w-0 gap-2 overflow-x-auto py-1 pr-2">
      {files.map((file) => (
        <li key={file.key} className="relative size-20 shrink-0">
          {file.picture ? (
            <Thumb file={file} className="size-full rounded-md border bg-muted object-cover" />
          ) : (
            <span
              title={file.name}
              className="flex size-full flex-col items-center justify-center gap-1 rounded-md border bg-muted px-1 text-muted-foreground"
            >
              <FileText aria-hidden="true" className="size-5 shrink-0" />
              <span className="line-clamp-2 w-full text-center text-[0.6875rem]/3 break-all">{file.name}</span>
            </span>
          )}
          <Remove
            label={removeLabel(file.name)}
            disabled={disabled}
            onClick={() => onRemove(file.key)}
            className="absolute top-0 right-0 size-7 rounded-bl-md bg-background/85"
          />
        </li>
      ))}
    </Rows>
  )
}

// One under another, with what each one is.
export function NoteRows({ files, label, removeLabel, onRemove, disabled }: FilesProps) {
  return (
    <Rows aria-label={label} className="flex min-w-0 flex-col gap-1">
      {files.map((file) => (
        <li key={file.key} className="flex min-w-0 items-start gap-3 py-1">
          <Thumb file={file} className="size-11 shrink-0 rounded-md bg-muted object-cover" />
          <div className="min-w-0 flex-1">
            <p className="text-sm break-all">{file.name}</p>
            {file.detail}
          </div>
          <Remove
            label={removeLabel(file.name)}
            disabled={disabled}
            onClick={() => onRemove(file.key)}
            className="size-11 shrink-0 rounded-md hover:bg-muted"
          />
        </li>
      ))}
    </Rows>
  )
}
