// Whole e-mail addresses in a line that was typed or pasted: where one is invited, nothing about it is asked of the
// server (docs/api.md, "Inviting an address").

const ADDRESS = /^[^\s@,;，；]+@[^\s@,;，；]+\.[^\s@,;，；]+$/

// What a pasted line puts around an address: brackets and quotes, "mailto:", the full stop of a sentence.
const BETWEEN = /[\s,;，；、<>()（）]+/
const bare = (word: string) =>
  word
    .replace(/^["'“‘]+/, '')
    .replace(/["'”’.。]+$/, '')
    .replace(/^mailto:/i, '')

// Each whole address once, as it was first written, and the words that are none, in their order.
export function splitAddresses(text: string): { addresses: string[]; rest: string } {
  const found = new Map<string, string>()
  const rest: string[] = []
  for (const word of text.split(BETWEEN)) {
    const address = bare(word)
    if (!ADDRESS.test(address)) {
      // Punctuation left by itself says nothing.
      if (/[\p{L}\p{N}@]/u.test(word)) rest.push(word)
    } else if (!found.has(address.toLowerCase())) found.set(address.toLowerCase(), address)
  }
  return { addresses: [...found.values()], rest: rest.join(' ') }
}

export const addressesIn = (text: string): string[] => splitAddresses(text).addresses
