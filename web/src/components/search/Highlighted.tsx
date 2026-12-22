import { snippetOf } from './searchModel'

// A text with what was searched marked in it.
export function Highlighted({ text, query }: { text: string | undefined; query: string }) {
  const segments = snippetOf(text, query)
  return (
    <>
      {segments.map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded-sm bg-brand/20 text-inherit">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  )
}
