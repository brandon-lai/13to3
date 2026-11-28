import { readFileSync } from "node:fs"
import path from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

import { Core } from "@/lib/sim/core"
import { Button, Condition, EventKind, Outcome, T } from "@/lib/sim/layout"

const root = path.resolve(__dirname, "..")
const native = JSON.parse(
  readFileSync(path.join(root, "tests/fixtures/native.json"), "utf8")
) as {
  seed: number
  condition: Condition
  assist: 0 | 1 | 2
  log: string
  hash: string
  outcome: Outcome
  score: number
}[]

const hexBytes = (h: string) =>
  Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16))

let core: Core
beforeAll(async () => {
  core = await Core.fromBytes(
    readFileSync(path.join(root, "public/sim/sim.wasm"))
  )
})

describe("the wasm core", () => {
  it("re-flies native flights to the same bit-for-bit end state", () => {
    for (const f of native) {
      const v = core.verify(
        { seed: f.seed, condition: f.condition, assist: f.assist },
        hexBytes(f.log)
      )
      expect(v.finished).toBe(true)
      expect(v.hash).toBe(f.hash)
      expect(v.outcome).toBe(f.outcome)
      expect(v.total).toBe(f.score)
    }
  })

  it("flies a live flight whose own log verifies to the same score", () => {
    const cfg = { seed: 5, condition: Condition.Calm, assist: 0 as const }
    const flight = core.create(cfg)
    let done = false
    while (!done) {
      done = flight.run(20)
      if (flight.newEvents().some((e) => e.kind === EventKind.CommitOpen))
        flight.press(Button.GO)
    }
    const tel = flight.telemetry()
    expect(tel[T.outcome]).toBe(Outcome.Caught)
    const v = core.verify(cfg, flight.log())
    expect(v.hash).toBe(flight.hash())
    expect(v.total).toBe(tel[T.scoreTotal])
    flight.free()
  })

  it("refuses a malformed log", () => {
    const v = core.verify(
      { seed: 1, condition: Condition.Calm, assist: 0 },
      new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff])
    )
    expect(v.finished).toBe(false)
  })
})
