// Whole e-mail addresses in a line that was typed or pasted: where one is invited, nothing about it is asked of the
// server (docs/api.md, "Inviting an address").

const ADDRESS = /^[^\s@,;，；]+@[^\s@,;，；]+\.[^\s@,;，；]+$/

// Each whole address once, as it was first written.
export function addressesIn(text: string): string[] {
  const found = new Map<string, string>()
  for (const word of text.split(/[\s,;，；]+/))
    if (ADDRESS.test(word) && !found.has(word.toLowerCase())) found.set(word.toLowerCase(), word)
  return [...found.values()]
}
