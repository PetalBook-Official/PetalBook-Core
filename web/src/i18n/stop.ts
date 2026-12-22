// A text a person wrote, as a sentence inside another text: with a full stop (`mark`), unless it ends in one of its own.
export function stop(text: string, mark: '.' | '。'): string {
  const t = text.trim()
  if (!/[.。!！?？…]$/.test(t)) return t + mark
  // A Latin full stop before Chinese text needs a space after it.
  return mark === '。' && /[.!?]$/.test(t) ? `${t} ` : t
}
