import { Switch as SwitchPrimitive } from '@base-ui/react/switch'

const TRACK =
  'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent bg-input transition-colors duration-base ease-move data-checked:bg-primary'
const THUMB =
  'pointer-events-none block size-4 translate-x-[1px] rounded-full bg-background shadow-sm ring-1 ring-foreground/10 transition-transform duration-base ease-move data-checked:translate-x-[17px]'

// The look alone, for a row that is itself the control (a menu's switch row): it says nothing and takes no press.
function SwitchMark({ checked }: { checked: boolean }) {
  const on = checked ? '' : undefined
  return (
    <span aria-hidden="true" data-slot="switch-mark" data-checked={on} className={TRACK}>
      <span data-checked={on} className={THUMB} />
    </span>
  )
}

// An on/off control. On a touch screen an invisible box around it (touch-hit) makes the tap area 44 px tall (the look does not change). Built on the library's switch, so it is a real
// role="switch" with the keyboard and screen-reader behavior that comes with it.
// Its look is the same everywhere: the thumb travels a fixed way, so it takes no class. With words beside it: SwitchField.
function Switch(props: Omit<SwitchPrimitive.Root.Props, 'className' | 'style'>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={`${TRACK} touch-hit cursor-pointer outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-disabled:cursor-not-allowed data-disabled:opacity-50`}
      {...props}
    >
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className={THUMB} />
    </SwitchPrimitive.Root>
  )
}

export { Switch, SwitchMark }
