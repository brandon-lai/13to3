// Short links for leaderboard runs: /r/42 forwards to the replay, which lives in the fragment.
import { encodeReplay, type Assist } from "@/lib/game/run"
import { runById } from "@/lib/server/board"
import { hasDatabase } from "@/lib/server/db"
import type { Condition } from "@/lib/sim/layout"

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params
  const run = hasDatabase ? await runById(id).catch(() => null) : null
  const to = new URL(
    run
      ? `/replay#${encodeReplay({ seed: run.seed, condition: run.condition as Condition, assist: run.assist as Assist }, run.log, run.version)}`
      : "/leaderboard",
    req.url
  )
  return Response.redirect(to, run ? 307 : 302)
}
