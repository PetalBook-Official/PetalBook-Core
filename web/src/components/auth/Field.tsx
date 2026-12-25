import { useId, useLayoutEffect, useState, type ComponentProps, type Ref } from 'react'
import { takeFocus } from '@/lib/keepKeyboard'
import { Input } from '@/components/ui/input'
import { Reveal } from '@/components/ui/motion'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/ui/field-mark'

// A labeled input with its help and error text tied to it, so a screen reader
// reads them with the field and an invalid field says so.
export function Field({
  label,
  help,
  error,
  inputRef,
  requiredMark,
  autoFocus,
  ...input
}: { label: string; help?: string; error?: string; inputRef?: Ref<HTMLInputElement>; requiredMark?: boolean } & Omit<
  ComponentProps<'input'>,
  'ref'
>) {
  const id = useId()
  // (Not React's own: a step that slides in is given the focus once it stands.)
  const [first] = useState(autoFocus)
  useLayoutEffect(() => {
    const el = first && document.getElementById(id)
    if (el) takeFocus(el)
  }, [first, id])
  const helpId = `${id}-help`
  const errorId = `${id}-error`
  const described = [help ? helpId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        {requiredMark && <RequiredMark />}
      </Label>
      <Input
        id={id}
        ref={inputRef}
        aria-describedby={described}
        aria-invalid={error ? true : undefined}
        aria-required={requiredMark ? true : undefined}
        {...input}
      />
      {help && (
        <p id={helpId} className="text-xs text-muted-foreground">
          {help}
        </p>
      )}
      <Reveal open={!!error}>
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      </Reveal>
    </div>
  )
}

// A message about the whole form. `role="alert"` makes it announced when it
// appears; it can also take focus (see `focusRef`) so keyboard users land on it.
export function FormMessage({
  children,
  tone = 'error',
  focusRef,
  className = '',
}: {
  children: React.ReactNode
  tone?: 'error' | 'info'
  focusRef?: Ref<HTMLParagraphElement>
  className?: string
}) {
  if (!children) return null
  return (
    <p
      ref={focusRef}
      tabIndex={-1}
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-md border px-3 py-2 text-sm outline-none ${tone === 'error' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-border bg-muted text-foreground'} ${className}`}
    >
      {children}
    </p>
  )
}

// The message of a page's form, which opens and closes: what is below it moves over. While another try is on its way
// (`stale`) the last message stays, dimmed, so the page does not jump twice; each new one (`attempt`), the same words
// again too, is a new element: it fades in, is announced and can take focus.
export function FormNotice({
  children,
  attempt = 0,
  stale,
  className = '',
  ...message
}: ComponentProps<typeof FormMessage> & { attempt?: number; stale?: boolean }) {
  return (
    <Reveal open={!!children}>
      <FormMessage
        key={attempt}
        {...message}
        className={`${attempt > 0 ? 'pb-fade ' : ''}transition-opacity duration-fast ${stale ? 'opacity-60' : ''} ${className}`}
      >
        {children}
      </FormMessage>
    </Reveal>
  )
}
