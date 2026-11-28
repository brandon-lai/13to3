// Applies db/migrations/*.sql in order, once each. Run: DATABASE_URL=... npm run db:migrate
import { readdirSync, readFileSync } from "node:fs"

import postgres from "postgres"

const url = process.env.DATABASE_URL
if (!url) {
  console.error("Set DATABASE_URL to the Postgres connection string first.")
  process.exit(1)
}
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} })
await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`
const dir = new URL("../../db/migrations/", import.meta.url)
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  const [done] = await sql`select 1 from schema_migrations where name = ${file}`
  if (done) continue
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(new URL(file, dir), "utf8"))
    await tx`insert into schema_migrations (name) values (${file})`
  })
  console.log(`applied ${file}`)
}
await sql.end()
console.log("database is up to date")
