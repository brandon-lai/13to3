// Leaderboard reads and writes. One row per verified catch; boards rank each pilot name's best.
import "server-only"

import { Condition } from "@/lib/sim/layout"

import { db } from "./db"

export type BoardRow = {
  id: string
  name: string
  score: number
  createdAt: string
}

export type NewRun = {
  name: string
  assist: number
  condition: number
  seed: number
  day: string
  score: number
  outcome: number
  log: Uint8Array
  hash: string
  version: number
  submitter: string
}

/** The daily board is per UTC day; the others are all-time. */
const daily = (condition: number) => condition === Condition.Daily

export async function topRuns(
  assist: number,
  condition: number,
  day: string,
  limit = 50
): Promise<BoardRow[]> {
  const sql = db()
  const rows = await sql<
    { id: string; name: string; score: number; created_at: Date }[]
  >`
    select id::text, name, score, created_at from (
      select distinct on (lower(name)) id, name, score, created_at
      from runs
      where assist = ${assist} and condition = ${condition} ${daily(condition) ? sql`and day = ${day}` : sql``}
      order by lower(name), score desc, created_at asc
    ) best
    order by score desc, created_at asc
    limit ${limit}`
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    score: r.score,
    createdAt: r.created_at.toISOString(),
  }))
}

export async function rankOf(run: {
  assist: number
  condition: number
  day: string
  score: number
  name: string
}): Promise<number> {
  const sql = db()
  const [r] = await sql<{ rank: number }[]>`
    select count(*)::int + 1 as rank from (
      select lower(name) as n, max(score) as best from runs
      where assist = ${run.assist} and condition = ${run.condition} ${daily(run.condition) ? sql`and day = ${run.day}` : sql``}
      group by lower(name)
    ) b
    where b.best > ${run.score} and b.n <> lower(${run.name})`
  return r.rank
}

/** Inserts a verified run. Posting the same flight twice is a no-op that returns the first post. */
export async function insertRun(run: NewRun): Promise<{
  id: string
  duplicate: boolean
  name: string
  score: number
  day: string
}> {
  const sql = db()
  const inserted = await sql<{ id: string }[]>`
    insert into runs (name, assist, condition, seed, day, score, outcome, log, hash, version, submitter)
    values (${run.name}, ${run.assist}, ${run.condition}, ${run.seed}, ${run.day}, ${run.score}, ${run.outcome}, ${Buffer.from(run.log)}, ${run.hash}, ${run.version}, ${run.submitter})
    on conflict (hash, seed, condition, assist) do nothing
    returning id::text`
  if (inserted.length)
    return {
      id: inserted[0].id,
      duplicate: false,
      name: run.name,
      score: run.score,
      day: run.day,
    }
  const [first] = await sql<
    { id: string; name: string; score: number; day: Date }[]
  >`
    select id::text, name, score, day from runs
    where hash = ${run.hash} and seed = ${run.seed} and condition = ${run.condition} and assist = ${run.assist}`
  return {
    id: first.id,
    duplicate: true,
    name: first.name,
    score: first.score,
    day: first.day.toISOString().slice(0, 10),
  }
}

export async function acceptedLastHour(submitter: string): Promise<number> {
  const sql = db()
  const [r] = await sql<
    { n: number }[]
  >`select count(*)::int as n from runs where submitter = ${submitter} and created_at > now() - interval '1 hour'`
  return r.n
}

export async function runById(id: string) {
  if (!/^\d{1,18}$/.test(id)) return null
  const sql = db()
  const [r] = await sql<
    {
      seed: string
      condition: number
      assist: number
      log: Buffer
      version: number
    }[]
  >`
    select seed::text, condition, assist, log, version from runs where id = ${id}`
  return r
    ? {
        seed: Number(r.seed),
        condition: r.condition,
        assist: r.assist,
        log: new Uint8Array(r.log),
        version: r.version,
      }
    : null
}
