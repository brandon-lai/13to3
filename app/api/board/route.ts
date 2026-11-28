import reference from "@/data/reference.json"
import { utcDay } from "@/lib/game/run"
import { topRuns } from "@/lib/server/board"
import { hasDatabase } from "@/lib/server/db"

const int = (v: string | null, lo: number, hi: number) =>
  v !== null && /^\d+$/.test(v) && Number(v) >= lo && Number(v) <= hi
    ? Number(v)
    : null

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const assist = int(q.get("assist"), 0, 2) ?? 0
  const condition = int(q.get("condition"), 0, 4) ?? 0
  const dayParam = q.get("day")
  const day =
    dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : utcDay()
  const ref =
    reference.runs.find(
      (r) => r.condition === condition && r.assist === assist
    ) ?? null
  if (!hasDatabase)
    return Response.json({
      connected: false,
      assist,
      condition,
      day,
      runs: [],
      reference: ref,
    })
  try {
    const runs = await topRuns(assist, condition, day)
    return Response.json(
      { connected: true, assist, condition, day, runs, reference: ref },
      {
        headers: {
          "cache-control": "public, s-maxage=15, stale-while-revalidate=60",
        },
      }
    )
  } catch (e) {
    console.error("leaderboard read failed", e)
    return Response.json(
      { message: "The leaderboard couldn't be read." },
      { status: 500 }
    )
  }
}
