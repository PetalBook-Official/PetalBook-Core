// Keeps a page scrollable that ends right after a field with a list (lib/listRoom), on a touch screen, so that the field can
// be brought as high as the list needs over the keyboard. In the box the list is placed by; nothing of it is seen, and it
// moves nothing.
export function ListRoom({ px }: { px: number }) {
  return (
    <span
      aria-hidden="true"
      data-slot="list-room"
      className="pointer-events-none invisible absolute top-full left-0 hidden w-px pointer-coarse:block"
      style={{ height: px + 8 }}
    />
  )
}
