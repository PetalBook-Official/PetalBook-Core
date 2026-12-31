// Links that show the email address they lead to.
//
// The writer puts every such link in angle brackets, `<me@example.com>`. Markdown reads that form only when the
// domain is a proper one. A bare address in a text is read more freely (`root@web_1.local`), so its link would come
// back as text in brackets, with one more pair on each save. Such a link is written as the bare address where
// that reads back as this link, and else with its target, `[root@web_1.local](mailto:root@web_1.local)`.

import type { MdNode } from './types'

// What Markdown takes in angle brackets.
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?'
const BRACKETED = new RegExp(`^[A-Za-z0-9.!#$%&'*+/=?^_\`{|}~-]+@${LABEL}(?:\\.${LABEL})*$`)
// What it takes as a bare address: a dot in the domain, and a letter at its end. (An underscore at the start could
// open emphasis.)
const BARE = /^(?!_)[\w+.-]+@(?=.*\.)(?:[\w-]|\.(?=[A-Za-z0-9]))*[A-Za-z]$/

// Whether a bare address can stand after this text, and before it: nothing that would belong to the address.
const canFollow = (text: string) => !/[\w+\-./@\\$]$/.test(text)
const canPrecede = (text: string) => !/^(?:[\w\-@]|\.+[\w\-@])/.test(text)

const EMPHASIS = new Set(['strong', 'emphasis', 'delete'])

interface Edges {
  // Whether a bare address can stand at the start and at the end of the nodes.
  start: boolean
  end: boolean
  // The nodes stand in emphasis.
  inside: boolean
}

export function writeAddresses(nodes: MdNode[], edges: Edges = { start: true, end: true, inside: false }): MdNode[] {
  const last = nodes.length - 1
  const fits = (node: MdNode, can: (text: string) => boolean) =>
    node.type === 'break' || (node.type === 'text' && can(node.value))
  return nodes.map((node, i) => {
    if (node.type !== 'link' && !EMPHASIS.has(node.type)) return node
    const start = i === 0 ? edges.start : fits(nodes[i - 1], canFollow)
    const end =
      i === last
        ? edges.end
        : fits(nodes[i + 1], canPrecede) &&
          // Full stops alone do not say what comes after them.
          (i + 1 === last || !/^\.+$/.test(nodes[i + 1].value ?? ''))
    if (node.type !== 'link') {
      // Where emphasis meets more emphasis, the writer may take other marks or write the letter beside them as a
      // reference, which would break a bare address.
      const { inside } = edges
      const at = { start: start && !(inside && i === 0), end: end && !(inside && i === last), inside: true }
      return { ...node, children: writeAddresses(node.children!, at) }
    }
    const [text, ...more] = node.children!
    if (more.length || text?.type !== 'text' || node.title || node.url !== `mailto:${text.value}`) return node
    const address: string = text.value
    if (BRACKETED.test(address)) return node
    if (start && end && BARE.test(address)) return { type: 'bareAddress', value: address }
    // In two pieces: the writer uses angle brackets only for a link with a single text.
    const pieces = [address.slice(0, 1), address.slice(1)]
    return { ...node, children: pieces.map((value) => ({ type: 'text', value })) }
  })
}
