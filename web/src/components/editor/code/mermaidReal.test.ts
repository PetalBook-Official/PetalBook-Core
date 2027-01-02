// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderDiagram } from './mermaidRender'

// The library itself, not a stand-in: what the picture needs of it may change with a version.
const draw = async (text: string, dark = false) => decodeURIComponent((await renderDiagram(text, dark)).split(',')[1]!)

describe('a picture made by mermaid', () => {
  it.each([false, true])('has its colours in itself, not in variables (dark: %s)', async (dark) => {
    for (const text of [
      'flowchart LR\n  A[One] -->|yes| B{Two}',
      'sequenceDiagram\n  A->>B: hello',
      'pie title Pets\n  "Dogs" : 3\n  "Cats" : 1',
      'journey\n  title My day\n  section Work\n    Make tea: 5: Me',
      '---\nconfig:\n  output:\n    cssVariables: true\n---\nflowchart LR\n  A --> B',
    ]) {
      const svg = await draw(text, dark)
      expect(svg).toMatch(/(fill|stroke)="#/)
      expect(svg).not.toContain('var(')
      expect(svg).not.toMatch(/<foreignObject/i)
    }
  })

  it('can be hand-drawn', async () => {
    const plain = await draw('flowchart LR\n  A --> B')
    const sketched = await draw('%%{init: {"look": "handDrawn"}}%%\nflowchart LR\n  A --> B')
    expect(sketched.length).toBeGreaterThan(plain.length * 2)
  })

  it('keeps markup in a label as text and drops links that run a script', async () => {
    const svg = await draw(
      '%%{init: {"securityLevel": "loose", "htmlLabels": true}}%%\nflowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B\n  click B "javascript:alert(1)"',
    )
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    expect(doc.querySelector('img, image, script, foreignObject, a')).toBeNull()
    expect(svg).not.toContain('javascript:')
  })
})
