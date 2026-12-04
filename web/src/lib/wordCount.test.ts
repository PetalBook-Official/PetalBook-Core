import { describe, expect, it } from 'vitest'
import { countCharacters, countWords } from './wordCount'

describe('countWords', () => {
  it('counts Han characters one by one and spaced words by run', () => {
    expect(countWords('你好世界')).toBe(4)
    expect(countWords('hello world')).toBe(2)
    expect(countWords('PetalBook 是笔记')).toBe(4)
    expect(countWords('')).toBe(0)
    expect(countWords(' \n\t ')).toBe(0)
  })

  it('keeps apostrophes and hyphens between letters, and points and commas between digits, inside one word', () => {
    expect(countWords("don't stop")).toBe(2)
    expect(countWords('don’t')).toBe(1)
    expect(countWords('3.14 apples')).toBe(2)
    expect(countWords('1,234,567')).toBe(1)
    expect(countWords('well-known')).toBe(1)
    expect(countWords("rock'n'roll")).toBe(1)
  })

  it('does not join across other punctuation', () => {
    expect(countWords('a - b')).toBe(2)
    expect(countWords('end.Start')).toBe(2)
    expect(countWords('1, 2')).toBe(2)
    expect(countWords('3.')).toBe(1)
    expect(countWords("'quoted'")).toBe(1)
    expect(countWords('x--y')).toBe(2)
    expect(countWords('a.b')).toBe(2)
  })

  it('counts kana and kanji by character, with the prolonged sound mark and the repeat mark', () => {
    expect(countWords('カタカナー')).toBe(5)
    expect(countWords('ひらがな')).toBe(4)
    expect(countWords('人々')).toBe(2)
    expect(countWords('ㄅㄆㄇ')).toBe(3)
    // A voiced-sound mark that is a mark of its own belongs to the kana before it.
    expect(countWords('が')).toBe(1)
  })

  it('counts Hangul by run, because Korean is written with spaces', () => {
    expect(countWords('한국어 문장')).toBe(2)
  })

  it('counts letters, marks and digits and nothing else', () => {
    expect(countWords('🙂!!')).toBe(0)
    expect(countWords('...—…')).toBe(0)
    expect(countWords('a1')).toBe(1)
    expect(countWords('№5')).toBe(1)
    expect(countWords('$5 + 3 = 8')).toBe(3)
  })

  it('counts nothing for emoji, with skin tones, joiners and variation selectors', () => {
    expect(countWords('👍🏽')).toBe(0)
    expect(countWords('👨‍👩‍👧')).toBe(0)
    expect(countWords('❤️')).toBe(0)
    expect(countWords('🇯🇵')).toBe(0)
    expect(countWords('ok 👍🏽 fine')).toBe(2)
  })

  it('counts a letter with its combining marks once', () => {
    expect(countWords('école')).toBe(1)
    expect(countWords('café au lait')).toBe(3)
    expect(countWords('résumé-style')).toBe(1)
    expect(countWords('́')).toBe(0)
  })

  it('counts mixed text', () => {
    expect(countWords('Go 语言 v1.22 发布了！')).toBe(7)
    expect(countWords('日本語とEnglishのmix')).toBe(7)
    expect(countWords('第3章')).toBe(3)
  })

  it('counts a code block like any other text', () => {
    expect(countWords('const a = 1\nreturn a')).toBe(5)
  })

  it('counts a Thai phrase between spaces as one word, which is the rule for scripts written without spaces', () => {
    expect(countWords('สวัสดีครับ')).toBe(1)
    expect(countWords('สวัสดีครับ ผมชื่อสมชาย')).toBe(2)
  })
})

describe('countCharacters', () => {
  it('counts code points that are not white space', () => {
    expect(countCharacters('你好 世界')).toBe(4)
    expect(countCharacters('a b\n c\t')).toBe(3)
    expect(countCharacters('')).toBe(0)
  })

  it('counts an emoji once, and its joiners and tones as the code points they are', () => {
    expect(countCharacters('🙂')).toBe(1)
    expect(countCharacters('👍🏽')).toBe(2)
    expect(countCharacters('👨‍👩‍👧')).toBe(5)
    expect(countCharacters('é')).toBe(2)
  })
})
