// The server's order of versions (docs/api.md, "Versions of a platform"), for two that are version numbers.
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => {
    const [core] = v.split('+')
    const dash = core!.indexOf('-')
    const numbers = (dash < 0 ? core! : core!.slice(0, dash)).split('.').map(Number)
    return { numbers, pre: dash < 0 ? null : core!.slice(dash + 1).split('.') }
  }
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 4; i++) {
    const d = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0)
    if (d) return Math.sign(d)
  }
  if (!x.pre || !y.pre) return Number(!x.pre) - Number(!y.pre)
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1
    const [pn, qn] = [/^\d+$/.test(p), /^\d+$/.test(q)]
    const d = pn && qn ? Number(p) - Number(q) : pn !== qn ? (pn ? -1 : 1) : p < q ? -1 : p > q ? 1 : 0
    if (d) return Math.sign(d)
  }
  return 0
}
