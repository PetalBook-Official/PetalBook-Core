import { describe, expect, it } from 'vitest'
import source from './switch.tsx?raw'

const files = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true })

// The thumb travels a fixed way, so the switch takes no class where it is used (its type says so).
describe('switch', () => {
  it('has the same room at both ends as above and below', () => {
    const px = (pattern: RegExp) => Number(source.match(pattern)?.[1]) * 4
    const [height, width, thumb] = [px(/ h-([\d.]+) /), px(/ w-([\d.]+) /), px(/ size-([\d.]+) /)]
    const off = Number(source.match(/ translate-x-\[(\d+)px\]/)?.[1])
    const on = Number(source.match(/data-checked:translate-x-\[(\d+)px\]/)?.[1])
    const border = 1
    const room = (height - thumb) / 2
    expect({ off: border + off, on: width - border - on - thumb }).toEqual({ off: room, on: room })
  })

  it("is the only one: nothing else is built on the library's switch", () => {
    const others = Object.entries(files)
      .filter(([path, code]) => !path.includes('.test.') && /@base-ui\/react\/switch|role="switch"/.test(code))
      .map(([path]) => path)
    expect(others).toEqual(['/src/components/ui/switch.tsx'])
  })
})
