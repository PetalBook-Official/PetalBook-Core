// What is in a zip, read from its end: the list of its files, without unpacking anything or reading the whole of it.
// (Zips of the app's own exports: under 4 GiB and 65,535 files.)

export interface ZipEntry {
  name: string
  // As it lies in the zip.
  packed: number
  // 0: stored, 8: deflated.
  method: number
  // Where its own header begins.
  at: number
}

const END = 0x06054b50
const LISTED = 0x02014b50
const END_SIZE = 22

/** The files of the zip; null where the end is missing or does not fit, as when the download was cut short. */
export async function zipEntries(zip: Blob): Promise<ZipEntry[] | null> {
  const tailAt = Math.max(0, zip.size - END_SIZE - 0xffff)
  const tail = new DataView(await zip.slice(tailAt).arrayBuffer())
  let end = tail.byteLength - END_SIZE
  while (
    end >= 0 &&
    !(tail.getUint32(end, true) === END && end + END_SIZE + tail.getUint16(end + 20, true) === tail.byteLength)
  )
    end--
  if (end < 0) return null
  const count = tail.getUint16(end + 10, true)
  const size = tail.getUint32(end + 12, true)
  const at = tail.getUint32(end + 16, true)
  if (at + size > tailAt + end) return null
  const bytes = await zip.slice(at, at + size).arrayBuffer()
  const list = new DataView(bytes)
  const out: ZipEntry[] = []
  const words = new TextDecoder()
  let i = 0
  for (let n = 0; n < count; n++) {
    if (i + 46 > size || list.getUint32(i, true) !== LISTED) return null
    const name = list.getUint16(i + 28, true)
    if (i + 46 + name > size) return null
    out.push({
      name: words.decode(new Uint8Array(bytes, i + 46, name)),
      method: list.getUint16(i + 10, true),
      packed: list.getUint32(i + 20, true),
      at: list.getUint32(i + 42, true),
    })
    i += 46 + name + list.getUint16(i + 30, true) + list.getUint16(i + 32, true)
  }
  return out
}

/** The text of one file; null where it cannot be unpacked here. */
export async function zipText(zip: Blob, entry: ZipEntry): Promise<string | null> {
  const head = new DataView(await zip.slice(entry.at, entry.at + 30).arrayBuffer())
  if (head.byteLength < 30) return null
  const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true)
  const packed = zip.slice(from, from + entry.packed)
  if (entry.method === 0) return new TextDecoder().decode(await packed.arrayBuffer())
  if (entry.method !== 8 || typeof DecompressionStream === 'undefined') return null
  try {
    return await new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
  } catch {
    return null
  }
}
