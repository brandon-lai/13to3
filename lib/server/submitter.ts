// Who submitted a run, without keeping their address: an HMAC of the IP under a secret and
// the UTC day, so the same address can't be linked across days or recovered from the table.
import "server-only"

import { createHmac } from "node:crypto"

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")
  return (
    (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip"))?.trim() ||
    "unknown"
  )
}

export function submitterId(ip: string, day: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`${day}|${ip}`)
    .digest("base64url")
    .slice(0, 22)
}

/** Best-effort, per-instance limit on verification attempts, which cost a full flight of CPU. */
const attempts = new Map<string, number[]>()
export function allowAttempt(
  id: string,
  limit = 12,
  windowMs = 10 * 60_000
): boolean {
  const now = Date.now()
  const recent = (attempts.get(id) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= limit) return false
  recent.push(now)
  attempts.set(id, recent)
  if (attempts.size > 5000) attempts.clear()
  return true
}
