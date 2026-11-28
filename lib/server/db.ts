// The leaderboard database. With no DATABASE_URL the site runs without one: the API says so
// plainly and the leaderboard page shows the autopilot's reference runs instead.
import "server-only"

import postgres from "postgres"

export const hasDatabase = !!process.env.DATABASE_URL

type Sql = ReturnType<typeof postgres>
const g = globalThis as unknown as { __13to3Sql?: Sql }

export function db(): Sql {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set")
  // prepare: false keeps it working behind a transaction-mode pooler.
  g.__13to3Sql ??= postgres(process.env.DATABASE_URL, {
    prepare: false,
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
  })
  return g.__13to3Sql
}
