import type { Metadata } from "next"

import { FlyClient } from "./fly-client"

export const metadata: Metadata = {
  title: "Fly the return",
  description:
    "Bring the booster home from stage separation to the tower's arms. Make the tower call, or fly it yourself.",
}

function int(
  v: string | string[] | undefined,
  lo: number,
  hi: number
): number | undefined {
  if (typeof v !== "string" || !/^\d+$/.test(v)) return undefined
  const n = Number(v)
  return n >= lo && n <= hi ? n : undefined
}

export default async function FlyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  return (
    <FlyClient
      assist={int(sp.a, 0, 2)}
      condition={int(sp.c, 0, 4)}
      seed={int(sp.s, 0, 0xffffffff)}
    />
  )
}
