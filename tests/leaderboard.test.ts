// Leaderboard integration: real re-flights on the shipped wasm, against a real Postgres.
// Run with TEST_DATABASE_URL pointing at a migrated, disposable database:
//   TEST_DATABASE_URL=postgres://localhost/thirteen_to_three_test npm test
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { dailySeed, utcDay } from "@/lib/game/run"
import { Core } from "@/lib/sim/core"
import { Button, Condition, EventKind } from "@/lib/sim/layout"

const url = process.env.TEST_DATABASE_URL
if (url) process.env.DATABASE_URL = url

let core: Core
const IP = "203.0.113.77"

/** The Level 0 autopilot's flight, with the tower called GO the moment it can be. */
function autopilot(seed: number, condition: Condition): Uint8Array {
  const f = core.create({ seed, condition, assist: 0 })
  for (;;) {
    const done = f.run(250)
    if (f.newEvents().some((e) => e.kind === EventKind.CommitOpen))
      f.press(Button.GO)
    if (done) break
  }
  const log = f.log()
  f.free()
  return log
}

beforeAll(async () => {
  core = await Core.fromBytes(
    await readFile(join(__dirname, "../public/sim/sim.wasm"))
  )
})

describe("submission parsing", async () => {
  const { cleanName, dayFor, parseSubmission } =
    await import("@/lib/server/runs")

  it("takes plain pilot names and refuses links", () => {
    expect(cleanName("  Ada   L. ")).toBe("Ada L.")
    expect(cleanName("Zoë-7")).toBe("Zoë-7")
    expect(cleanName("a")).toBeNull()
    expect(cleanName("--")).toBeNull()
    expect(cleanName("www.spam.com")).toBeNull()
    expect(cleanName("<script>")).toBeNull()
  })

  it("rejects logs that aren't bytes", () => {
    expect(
      parseSubmission({
        name: "Ada",
        seed: 1,
        condition: 0,
        assist: 0,
        log: [1, 256],
      })
    ).toBeTypeOf("string")
    expect(
      parseSubmission({
        name: "Ada",
        seed: 1,
        condition: 9,
        assist: 0,
        log: [1],
      })
    ).toBeTypeOf("string")
  })

  it("holds the daily board to today's seed, with a grace day", () => {
    const now = new Date("2026-03-14T00:20:00Z")
    expect(
      dayFor({ condition: Condition.Daily, seed: dailySeed("2026-03-14") }, now)
    ).toBe("2026-03-14")
    expect(
      dayFor({ condition: Condition.Daily, seed: dailySeed("2026-03-13") }, now)
    ).toBe("2026-03-13")
    expect(
      dayFor({ condition: Condition.Daily, seed: dailySeed("2026-03-01") }, now)
    ).toBeNull()
  })
})

describe.skipIf(!url)("leaderboard against Postgres", async () => {
  const { db } = await import("@/lib/server/db")
  const { submit } = await import("@/lib/server/runs")
  const { topRuns } = await import("@/lib/server/board")

  beforeAll(async () => {
    await db()`truncate runs restart identity`
  })
  afterAll(async () => {
    await db().end()
  })

  it("posts the server's score for a verified catch, not the claimed one", async () => {
    const log = autopilot(1, Condition.Calm)
    const truth = core.verify(
      { seed: 1, condition: Condition.Calm, assist: 0 },
      log
    )
    const r = await submit(
      {
        name: "Ada",
        seed: 1,
        condition: Condition.Calm,
        assist: 0,
        log,
        claimed: 1000,
      },
      IP
    )
    expect(r.status).toBe(201)
    expect(r.body.score).toBe(Math.round(truth.total))
    expect(r.body.rank).toBe(1)
  })

  it("treats the same flight posted twice as one run", async () => {
    const log = autopilot(1, Condition.Calm)
    const r = await submit(
      { name: "Ada again", seed: 1, condition: Condition.Calm, assist: 0, log },
      IP
    )
    expect(r.status).toBe(200)
    expect(r.body.duplicate).toBe(true)
    const [{ n }] = await db()<
      { n: number }[]
    >`select count(*)::int as n from runs`
    expect(n).toBe(1)
  })

  it("refuses a log that doesn't catch when the server flies it", async () => {
    // The same flight with no presses: nobody calls the tower GO, so the booster diverts.
    const forged = core.create({
      seed: 1,
      condition: Condition.Calm,
      assist: 0,
    })
    while (!forged.run(250));
    const r = await submit(
      {
        name: "Mallory",
        seed: 1,
        condition: Condition.Calm,
        assist: 0,
        log: forged.log(),
        claimed: 999,
      },
      IP
    )
    forged.free()
    expect(r.status).toBe(422)
    expect(r.body.score).toBeUndefined()
  })

  it("refuses an expired daily seed", async () => {
    const r = await submit(
      {
        name: "Ada",
        seed: dailySeed("2001-01-01"),
        condition: Condition.Daily,
        assist: 0,
        log: autopilot(1, Condition.Calm),
      },
      IP
    )
    expect(r.status).toBe(422)
  })

  it("ranks each pilot's best and orders the board by score", async () => {
    const a = autopilot(1, Condition.Typical)
    const b = autopilot(2, Condition.Typical)
    const ra = await submit(
      {
        name: "Grace",
        seed: 1,
        condition: Condition.Typical,
        assist: 0,
        log: a,
      },
      IP
    )
    const rb = await submit(
      {
        name: "Katherine",
        seed: 2,
        condition: Condition.Typical,
        assist: 0,
        log: b,
      },
      IP
    )
    expect([ra.status, rb.status]).toEqual([201, 201])
    const board = await topRuns(0, Condition.Typical, utcDay())
    expect(board.map((r) => r.name).sort()).toEqual(["Grace", "Katherine"])
    expect(board[0].score).toBeGreaterThanOrEqual(board[1].score)
    const top = board[0].name === "Grace" ? ra : rb
    expect(top.body.rank).toBe(1)
  })

  it("keeps no IP address", async () => {
    const cols = await db()<
      { column_name: string }[]
    >`select column_name from information_schema.columns where table_name = 'runs'`
    expect(cols.map((c) => c.column_name)).not.toContain("ip")
    const rows = await db()<{ submitter: string }[]>`select submitter from runs`
    for (const r of rows) {
      expect(r.submitter).not.toContain(IP)
      expect(r.submitter).not.toContain("203")
    }
  })
})
