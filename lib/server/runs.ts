// Validating and verifying a leaderboard submission. Kept apart from the route so the
// integration test can drive it without an HTTP server.
import "server-only"

import { dailySeed, utcDay, type Assist } from "@/lib/game/run"
import { Condition, Outcome } from "@/lib/sim/layout"

import { acceptedLastHour, insertRun, rankOf } from "./board"
import { hasDatabase } from "./db"
import { allowAttempt, submitterId } from "./submitter"
import { core } from "./verify"

export const MAX_LOG = 65_536

export type Submission = {
  name: string
  seed: number
  condition: Condition
  assist: Assist
  log: Uint8Array
  claimed?: number
}
export type Result = {
  status: number
  body: {
    message: string
    score?: number
    rank?: number
    id?: string
    duplicate?: boolean
  }
}

const fail = (status: number, message: string): Result => ({
  status,
  body: { message },
})

/** Pilot names: 2 to 20 letters, digits, spaces and . _ ' -, with no links. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const name = raw.normalize("NFC").trim().replace(/\s+/g, " ")
  if (!/^[\p{L}\p{N} ._'-]{2,20}$/u.test(name)) return null
  if ((name.match(/[\p{L}\p{N}]/gu) ?? []).length < 2) return null
  if (/https?|www\.|\.(com|net|org|io|gg|xyz)\b/i.test(name)) return null
  return name
}

export function parseSubmission(body: unknown): Submission | string {
  if (!body || typeof body !== "object") return "Send the run as JSON."
  const b = body as Record<string, unknown>
  const name = cleanName(b.name)
  if (!name)
    return "Pilot names are 2 to 20 letters, numbers, spaces or . _ ' -"
  const int = (v: unknown, lo: number, hi: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi
      ? v
      : null
  const seed = int(b.seed, 0, 0xffffffff)
  const condition = int(b.condition, 0, Condition.Flight5)
  const assist = int(b.assist, 0, 2)
  if (seed === null || condition === null || assist === null)
    return "That run's seed, sky or level isn't valid."
  if (
    !Array.isArray(b.log) ||
    b.log.length === 0 ||
    b.log.length > MAX_LOG ||
    !b.log.every((v) => int(v, 0, 255) !== null)
  )
    return "That run's input log is damaged."
  return {
    name,
    seed,
    condition,
    assist: assist as Assist,
    log: Uint8Array.from(b.log as number[]),
    claimed: typeof b.claimed === "number" ? b.claimed : undefined,
  }
}

/** The daily board takes today's seed, or yesterday's for a flight that started before midnight. */
export function dayFor(
  s: { condition: Condition; seed: number },
  now = new Date()
): string | null {
  const today = utcDay(now)
  if (s.condition !== Condition.Daily) return today
  const yesterday = utcDay(new Date(now.getTime() - 86_400_000))
  if (s.seed === dailySeed(today)) return today
  if (s.seed === dailySeed(yesterday)) return yesterday
  return null
}

const devSecret = crypto.randomUUID()

export async function submit(
  s: Submission,
  ip: string,
  now = new Date()
): Promise<Result> {
  const day = dayFor(s, now)
  if (!day)
    return fail(422, "That daily seed has expired. Today's sky has a new one.")
  const secret =
    process.env.IP_HASH_SECRET ??
    (hasDatabase && process.env.NODE_ENV === "production" ? null : devSecret)
  if (!secret)
    return fail(
      503,
      "The leaderboard isn't configured yet. Your replay link still works."
    )
  const submitter = submitterId(ip, utcDay(now), secret)
  if (!allowAttempt(submitter))
    return fail(429, "That's a lot of runs in a few minutes. Try again in ten.")

  const c = await core()
  const v = c.verify(
    { seed: s.seed, condition: s.condition, assist: s.assist },
    s.log
  )
  if (!v.finished)
    return fail(
      422,
      "That run doesn't finish when the server flies it, so it can't be posted."
    )
  if (v.outcome !== Outcome.Caught)
    return fail(
      422,
      "Only catches go on the board, and the server's re-flight of this run didn't end in the arms."
    )
  const score = Math.round(v.total)
  if (!hasDatabase) {
    return {
      status: 503,
      body: {
        message: `The server re-flew your run and it scores ${score.toLocaleString("en-US")}, but the leaderboard isn't connected yet. Your replay link still works.`,
        score,
      },
    }
  }
  if ((await acceptedLastHour(submitter)) >= 20)
    return fail(
      429,
      "You've posted twenty runs this hour. The board will still be here in an hour."
    )
  const row = await insertRun({
    name: s.name,
    assist: s.assist,
    condition: s.condition,
    seed: s.seed,
    day,
    score,
    outcome: v.outcome,
    log: s.log,
    hash: v.hash,
    version: c.version,
    submitter,
  })
  const rank = await rankOf({
    assist: s.assist,
    condition: s.condition,
    day: row.day,
    score: row.score,
    name: row.name,
  })
  return {
    status: row.duplicate ? 200 : 201,
    body: {
      message: row.duplicate
        ? "This exact flight is already on the board."
        : "Verified and posted.",
      score: row.score,
      rank,
      id: row.id,
      duplicate: row.duplicate,
    },
  }
}
