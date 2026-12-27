// A zip of a few texts, stored as they are. (Its checksums are 0: what reads it here looks at the names.)

export function makeZip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const words = new TextEncoder()
  const parts: Uint8Array[] = []
  const list: Uint8Array[] = []
  let at = 0
  for (const [path, text] of Object.entries(files)) {
    const name = words.encode(path)
    const data = words.encode(text)
    const head = new DataView(new ArrayBuffer(30))
    head.setUint32(0, 0x04034b50, true)
    head.setUint32(18, data.length, true)
    head.setUint32(22, data.length, true)
    head.setUint16(26, name.length, true)
    const row = new DataView(new ArrayBuffer(46))
    row.setUint32(0, 0x02014b50, true)
    row.setUint32(20, data.length, true)
    row.setUint32(24, data.length, true)
    row.setUint16(28, name.length, true)
    row.setUint32(42, at, true)
    parts.push(new Uint8Array(head.buffer), name, data)
    list.push(new Uint8Array(row.buffer), name)
    at += 30 + name.length + data.length
  }
  const end = new DataView(new ArrayBuffer(22))
  const listed = list.reduce((n, b) => n + b.length, 0)
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, Object.keys(files).length, true)
  end.setUint16(10, Object.keys(files).length, true)
  end.setUint32(12, listed, true)
  end.setUint32(16, at, true)
  const all = [...parts, ...list, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((n, b) => n + b.length, 0))
  let i = 0
  for (const b of all) {
    out.set(b, i)
    i += b.length
  }
  return out
}

/** The files of a zip that `makeZip` made. */
export function readZip(zip: Uint8Array): { name: string; text: string }[] {
  const words = new TextDecoder()
  const out: { name: string; text: string }[] = []
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let at = 0
  while (at + 30 <= zip.length && view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true)
    const from = at + 30 + view.getUint16(at + 26, true)
    out.push({ name: words.decode(zip.subarray(at + 30, from)), text: words.decode(zip.subarray(from, from + size)) })
    at = from + size
  }
  return out
}
