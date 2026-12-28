// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readableText } from './readableText'

const body = (markdown: string) => readableText('', markdown)

describe('the text of a page for another app', () => {
  it('begins with the title and writes every kind of block without its Markdown', () => {
    const page = `# 计划

一段**粗体**、*斜体*、~~删除~~和\`代码\`。\\
下一行，价格 \\$5，公式 $a+b$。

## 清单

- 苹果
- 香蕉
  - 小的
- [ ] 未做
- [x] 做完了

3. 三
4. 四

> 引用的话

\`\`\`js
const a = 1 // **不变**
\`\`\`

| 名称 | 数量 |
| --- | --- |
| 梨 | 2 |

---

![一张照片](/assets/01A/p.jpg)

$$
E = mc^2
$$

脚注在此[^1]。

[^1]: 注的内容
`
    expect(readableText(' 周末 ', page)).toBe(
      [
        '周末',
        '计划',
        '一段粗体、斜体、删除和代码。\n下一行，价格 $5，公式 a+b。',
        '清单',
        '- 苹果\n- 香蕉\n  - 小的\n[ ] 未做\n[x] 做完了',
        '3. 三\n4. 四',
        '引用的话',
        'const a = 1 // **不变**',
        '名称\t数量\n梨\t2',
        '一张照片',
        'E = mc^2',
        '脚注在此[1]。',
        '[1] 注的内容',
      ].join('\n\n'),
    )
  })

  it('writes a link as words and address, and a link to a page as its words', () => {
    expect(
      body(
        '[官网](https://example.com/a) [暮雪](../Tang/暮雪.md "01JD3K8Q7Z") [附件](/assets/01A/a.pdf) <https://example.com> [写信](mailto:a@example.com) [引用][r]\n\n[r]: https://example.org',
      ),
    ).toBe(
      '官网 (https://example.com/a) 暮雪 附件 https://example.com 写信 (mailto:a@example.com) 引用 (https://example.org)',
    )
  })

  it('writes no address that only this device can open', () => {
    const made = body(
      [
        '[甲](petalbook://app/s/1) <petalbook://app/s/2> [乙](/device/api/spaces/s/files/a.png)',
        '[丙](blob:https://x/1) [丁](http://127.0.0.1:5575/s/1) http://127.0.0.1:8080/x [戊](http://localhost/p)',
        '![图](blob:abc) <img src="http://127.0.0.1/x.png">',
      ].join('\n\n'),
    )
    expect(made).not.toMatch(/petalbook:|\/device|blob:|127\.0\.0\.1|localhost/)
    expect(made).toContain('甲')
    expect(made).toContain('丁')
  })

  it('takes the words of HTML and runs none of it', () => {
    expect(body('<div>一<br>二<script>window.x = 1</script><style>a{}</style></div>\n\n甲<br>乙')).toBe(
      '一\n二\n\n甲\n乙',
    )
  })
})
