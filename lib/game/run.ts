// Run setup: conditions, seeds, and the shareable replay link.
import { Condition } from "@/lib/sim/layout"

export type Assist = 0 | 1 | 2

export type RunSpec = {
  seed: number
  condition: Condition
  assist: Assist
}

export const CONDITIONS: { id: Condition; name: string; blurb: string }[] = [
  { id: Condition.Calm, name: "Calm", blurb: "No wind. Every engine lights." },
  {
    id: Condition.Typical,
    name: "Typical",
    blurb: "A real Brownsville morning. Engines vary a little.",
  },
  {
    id: Condition.Bad,
    name: "Bad day",
    blurb: "Jet stream, gusts, weak engines, a relight that may fail.",
  },
  {
    id: Condition.Daily,
    name: "Today's sky",
    blurb: "One seed for everyone, for one day.",
  },
]

export const ASSISTS: {
  id: Assist
  name: string
  role: string
  you: string
}[] = [
  {
    id: 0,
    name: "Flight director",
    role: "Level 0",
    you: "Make the calls: commit to the tower or divert, and what to do when an engine won't light.",
  },
  {
    id: 1,
    name: "Guided",
    role: "Level 1",
    you: "Throttle, the boostback cutoff, lighting the landing burn, thirteen to three, and the aim point on the arms.",
  },
  {
    id: 2,
    name: "Stabilized",
    role: "Level 2",
    you: "All of that plus pitch and yaw, with only rate damping underneath.",
  },
]

export function conditionName(c: Condition): string {
  return c === Condition.Flight5
    ? "Flight 5 morning"
    : (CONDITIONS.find((x) => x.id === c)?.name ?? "Calm")
}

/** UTC calendar day, as YYYY-MM-DD. */
export function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10)
}

/** The daily challenge seed: the same 32-bit number everywhere on Earth for one UTC day. */
export function dailySeed(day = utcDay()): number {
  // FNV-1a over the date string.
  let h = 0x811c9dc5
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

export function randomSeed(): number {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return a[0] >>> 0
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

export function toBase64Url(bytes: Uint8Array): string {
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const n =
      (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63]
    if (i + 2 < bytes.length) out += B64[n & 63]
  }
  return out
}

export function fromBase64Url(s: string): Uint8Array | null {
  const out: number[] = []
  let buf = 0
  let bits = 0
  for (const ch of s) {
    const v = B64.indexOf(ch)
    if (v < 0) return null
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 255)
    }
  }
  return Uint8Array.from(out)
}

/** A replay link fragment: version, seed, condition, assist, then the encoded input log. */
export function encodeReplay(
  spec: RunSpec,
  log: Uint8Array,
  version: number
): string {
  const head = new Uint8Array(8)
  const dv = new DataView(head.buffer)
  dv.setUint8(0, version)
  dv.setUint32(1, spec.seed >>> 0, true)
  dv.setUint8(5, spec.condition)
  dv.setUint8(6, spec.assist)
  dv.setUint8(7, 0)
  const all = new Uint8Array(head.length + log.length)
  all.set(head)
  all.set(log, head.length)
  return toBase64Url(all)
}

export function decodeReplay(
  fragment: string
): { spec: RunSpec; log: Uint8Array; version: number } | null {
  const bytes = fromBase64Url(fragment.replace(/^#/, ""))
  if (!bytes || bytes.length < 8) return null
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const version = dv.getUint8(0)
  const seed = dv.getUint32(1, true)
  const condition = dv.getUint8(5) as Condition
  const assist = dv.getUint8(6)
  if (condition > Condition.Flight5 || assist > 2) return null
  return {
    spec: { seed, condition, assist: assist as Assist },
    log: bytes.slice(8),
    version,
  }
}
