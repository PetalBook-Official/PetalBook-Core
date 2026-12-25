// The words of a button that change while it is looked at (Retry, then Retrying…): it is as wide as the widest of them from
// the start. `also` are the others, which are not in the page as text.
export function SteadyLabel({ label, also }: { label: string; also: string[] }) {
  return (
    <span className="grid justify-items-center">
      <span>{label}</span>
      {[...new Set(also)].map((words) => (
        <span
          key={words}
          aria-hidden
          data-words={words}
          className="invisible h-0 overflow-hidden before:content-[attr(data-words)]"
        />
      ))}
    </span>
  )
}
