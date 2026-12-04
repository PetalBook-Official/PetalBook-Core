// How many words and characters a page's text has, for the page menu. There is no dictionary here, so a "word" is
// what the writing system itself marks:
//
//  - Han, Hiragana, Katakana and Bopomofo have no spaces between words, so each character counts as one (with the
//    prolonged sound mark ー and the repeat mark 々, which belong to the kana and the kanji they follow).
//  - Everything else counts by run: a maximal stretch of letters, marks and digits is one word. An apostrophe or a
//    hyphen between letters and a point or a comma between digits keep a run together ("don't", "well-known",
//    "3.14", "1,234").
//  - Punctuation, symbols, emoji and white space count nothing.
//
// Scripts written without spaces that are not in the first list (Thai, Lao, Khmer, Myanmar) are counted by run too,
// so a phrase between two spaces is one word: the word figure is then a low estimate, and the character figure is
// the exact one.

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Bopomofo}\\u30FC\\u3005'
// A letter, mark or digit that is not one of the characters counted one by one.
const UNIT = `(?:(?![${CJK}])[\\p{L}\\p{M}\\p{N}])`
const LETTER_AHEAD = `(?=(?![${CJK}])\\p{L})`
const WORD = new RegExp(
  // A character of the first kind takes the marks that follow it (a voiced-sound mark) and counts once.
  `([${CJK}])\\p{M}*` +
    `|${UNIT}+(?:(?<=[\\p{L}\\p{M}])['’-]${LETTER_AHEAD}${UNIT}+|(?<=\\p{N})[.,](?=\\p{N})${UNIT}+)*`,
  'gu',
)
const SOMETHING_TO_READ = /[\p{L}\p{N}]/u

export function countWords(text: string): number {
  let words = 0
  for (const m of text.matchAll(WORD)) {
    // A run of marks alone (the variation selector after an emoji) is not a word.
    if (m[1] !== undefined || SOMETHING_TO_READ.test(m[0])) words++
  }
  return words
}

// Code points that are not white space: an emoji is one however many bytes it takes, and a letter with its mark is two.
export function countCharacters(text: string): number {
  let n = 0
  for (const ch of text.replace(/\s+/gu, '')) {
    void ch
    n++
  }
  return n
}
