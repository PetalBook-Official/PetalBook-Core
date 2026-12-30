import { describe, expect, it } from 'vitest'
import { detectMarkdown, looksLikeMarkdown } from './detect'

const yes = (text: string) => expect(detectMarkdown(text), JSON.stringify(text)).toMatchObject({ markdown: true })
const no = (text: string) => expect(detectMarkdown(text), JSON.stringify(text)).toMatchObject({ markdown: false })

describe('is Markdown', () => {
  it('a heading', () => {
    yes('# 标题')
    yes('正文\n\n### 小节\n\n正文')
    yes('###### six')
  })
  it('a closed fence, with or without a language', () => {
    yes('```\ncode\n```')
    yes('说明\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n')
    yes('~~~\nx\n~~~')
  })
  it('a table', () => {
    yes('| a | b |\n| --- | --- |\n| 1 | 2 |')
    yes('a | b\n--- | ---\n1 | 2')
    yes('| 花 | 季节 |\n|:--|--:|\n| 栀子 | 夏 |')
  })
  it('lists of two or more items', () => {
    yes('- 一\n- 二')
    yes('1. 一\n2. 二')
    yes('* 一\n  * 嵌套')
    yes('- [ ] 待办')
  })
  it('two or more quote lines', () => yes('> 一\n> 二'))
  it('a link or an image', () => {
    yes('见[另一篇](https://example.com/x)。')
    yes('![图](/assets/a/b.png)')
    yes('[a](b "title")')
  })
  it('bold and strike', () => {
    yes('这是**粗体**')
    yes('~~删除~~')
  })
  it('two different weak signals', () => {
    yes('*斜体* 和 `代码`')
    yes('> 引用一行\n\n- 一条')
    yes('- 一条\n\n---')
  })
  it('a fence that is never closed, with another sign', () => yes('# 标题\n\n```js\nlet x'))
  it('a closed fence even in a script-looking text', () => yes('```sh\n$ npm run build;\n$ npm test;\n```'))
})

describe('is not Markdown', () => {
  it('ordinary text', () => {
    no('')
    no('一句话')
    no('第一行\n第二行\n\n第二段')
    no('诗行一\n诗行二\n诗行三')
  })
  it('a lone list item or quote line (chat text)', () => {
    no('- 一条')
    no('1. 引言')
    no('> 一行引用')
    no('2024. 一年')
  })
  it('a bare URL, a hash tag, an at-name', () => {
    no('https://example.com/a?b=c')
    no('#标签 和 #另一个')
    no('@someone 你好')
  })
  it('one weak signal', () => {
    no('用 `foo` 来调用')
    no('一个 *强调*')
    no('---')
    no('__init__.py')
  })
  it('spaces just inside the markers, and unbalanced ones', () => {
    no('2 * 3 * 4')
    no('a ** b ** c')
    no('**没有结尾')
    no('~单个波浪~ 约~10')
    no('snake_case_name 和 other_var_name')
  })
  it('table lookalikes', () => {
    no('a | b')
    no('a | b\n\nc | d')
    no('名称|说明\n- - -')
  })
  it('program code', () => {
    no('npm install;\n# run\nnpm start;')
    no('import os\nimport sys\n# comment\nprint(1)')
    no('const a = 1;\nconst b = 2;\n# not a heading')
    no('$ ls\n# a comment\n$ cd x')
    no('function f() {\n  return 1\n}')
  })
  it('an unclosed fence on its own', () => no('```js\nlet x'))
  it('text inside a fence is not inspected', () => {
    // Only the fence is Markdown here; the list-looking lines inside add nothing and the text still counts once.
    expect(detectMarkdown('```\n- a\n- b\n# c\n```').signals).toEqual(['fence'])
  })
  it('HTML', () => no('<p>text</p>'))
})

describe('details', () => {
  it('line endings do not matter', () => expect(looksLikeMarkdown('# a\r\n\r\ntext\r\n')).toBe(true))
  it('reports what it found', () => expect(detectMarkdown('# a\n\n- x\n- y').signals).toEqual(['heading', 'list']))
})

describe('pictures and links in every form Markdown has', () => {
  it('a picture without a description, and any address Markdown takes', () => {
    yes('![](https://example.com/a.png)')
    yes('![](a.png "标题")')
    yes('![](assets/花.png)')
    yes('![](<my pic.png>)')
    yes('![图](<https://example.com/my pic.png>)')
    yes('![](data:image/png;base64,iVBORw0KGgo=)')
    yes('![a \\[b\\]](u.png)')
    yes("[a](u 'T')")
    yes('[a](u (T))')
    yes('![](u "say \\"hi\\"")')
  })
  it('a reference to a definition that is there', () => {
    yes('![a][p]\n\n[p]: https://example.com/a.png')
    yes('见 [文档][d]。\n\n[d]: <my file.md> "T"')
    yes('[文档][]\n\n[文档]: https://example.com')
  })
  it('definitions beside one in use, and a link without a text', () => {
    yes('[x][a]\n\n[a]: https://example.com\n[b]: https://example.com')
    yes('[](https://example.com)')
  })
  it('a footnote with its note, and a formula block', () => {
    yes('说明。[^1]\n\n[^1]: 文字')
    yes('一[^a]，二[^b]。\n\n[^a]: 甲\n[^b]: 乙')
    yes('$$\n\\sum x\n$$')
    yes('公式：\n$$\nE = mc^2\n$$')
    yes('$$\nx\n$$')
  })
  it('a definition in its other forms and places', () => {
    yes('见[文档][d]\n\n[d]: ../a/b_(c).md')
    yes('[文档][d]\n\n# 链接\n[d]: #anchor')
    yes('- 见 [文档][d]\n\n[d]: mailto:a@example.com\n[e]: x.md')
  })
  it('but not their lookalikes in ordinary text', () => {
    no('![] 空的')
    no('好![](开心 了)')
    no('[](u)')
    no('[INFO]: started\n[INFO] ready')
    no('数组 a[i][j] 和 b[0][]')
    no('[1]: 见下文说明 谢谢')
    no('见 [a][b]，没有定义')
    no('[注意]: 明天开会')
    no('[a]: https://example.com\n只是一句话')
    no('脚注写作 [^1]')
    no('[^1]: 只有说明')
    no('价格 $$ 很高\n$$')
    no('$$\nnever closed')
    no('[a]: https://example.com "T"')
    no('[10:30]: https://zoom.us/j/1')
    no('[a]: <http://example.com>\n[b]: https://example.com')
  })
  it('nor code', () => {
    no('arr[i][j] = 1\n[j]: x')
    no('arr[i][j] = 1\n\n[j]: x')
    no('arr[i][j] = 1\n\n[j]: https://example.com')
    no('regex [^a]\n[^a]: not a')
    no('regex [^a]\n[^a]: not a\n[^a]: b')
    no('[^a]+x\n\n[^a]: not a')
    no('echo $$\n$$\nPID 1\n$$')
    no('$$\nPID 1\n$$')
  })
  it('in a time that grows with the text only', () => {
    const many = (piece: string, n = 40000) => piece.repeat(n)
    const notes = Array.from({ length: 8000 }, (_, i) => `[^${i}]: x`).join('\n')
    const texts = [many('['), many('!['), many('[](https://a'), many(']') + '[', many('[') + many(']'), notes]
    texts.push(many('[]('), many('[a]('), many('](a '), many('[^'), many('\\]['), many('[](<a'), many('[a]['))
    texts.push('[x]: u.md\n' + many('[a]['), '`' + many('a'))
    const start = performance.now()
    for (const text of texts) detectMarkdown(text)
    expect(performance.now() - start).toBeLessThan(3000)
  })
})
