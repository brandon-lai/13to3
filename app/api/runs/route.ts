import { clientIp } from "@/lib/server/submitter"
import { MAX_LOG, parseSubmission, submit } from "@/lib/server/runs"

// One verification re-flies a whole return, about a second and a half of CPU.
export const maxDuration = 30

export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0)
  if (length > MAX_LOG * 4 + 1024)
    return Response.json(
      { message: "That run is too large to be real." },
      { status: 413 }
    )
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ message: "Send the run as JSON." }, { status: 400 })
  }
  const parsed = parseSubmission(body)
  if (typeof parsed === "string")
    return Response.json({ message: parsed }, { status: 400 })
  try {
    const r = await submit(parsed, clientIp(req))
    return Response.json(r.body, { status: r.status })
  } catch (e) {
    console.error("leaderboard submit failed", e)
    return Response.json(
      {
        message: "The leaderboard hit an error. Your replay link still works.",
      },
      { status: 500 }
    )
  }
}
