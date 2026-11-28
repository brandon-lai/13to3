import type { Metadata } from "next"
import Link from "next/link"

import { EngineMark } from "@/components/brand/engine-diagram"
import { SiteFooter, SiteHeader } from "@/components/site/chrome"
import { ButtonLink } from "@/components/ui/button"
import reference from "@/data/reference.json"
import { ASSISTS, conditionName, utcDay } from "@/lib/game/run"
import { topRuns, type BoardRow } from "@/lib/server/board"
import { hasDatabase } from "@/lib/server/db"
import { Condition } from "@/lib/sim/layout"

export const metadata: Metadata = {
  title: "Leaderboard",
  description:
    "Verified catches by level and sky. Every score is the server's re-flight of the pilot's inputs.",
}

const SKIES = [
  Condition.Calm,
  Condition.Typical,
  Condition.Bad,
  Condition.Daily,
  Condition.Flight5,
]
const nf = new Intl.NumberFormat("en-US")
const when = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})

function int(
  v: string | string[] | undefined,
  lo: number,
  hi: number,
  fallback: number
): number {
  return typeof v === "string" &&
    /^\d+$/.test(v) &&
    Number(v) >= lo &&
    Number(v) <= hi
    ? Number(v)
    : fallback
}

const href = (assist: number, condition: number) =>
  `/leaderboard?assist=${assist}&condition=${condition}`

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const assist = int(sp.assist, 0, 2, 0)
  const condition = int(sp.condition, 0, 4, Condition.Calm)
  const day = utcDay()
  const ref = reference.runs.find(
    (r) => r.assist === assist && r.condition === condition
  )

  let runs: BoardRow[] | null = null
  let failed = false
  if (hasDatabase) {
    try {
      runs = await topRuns(assist, condition, day)
    } catch (e) {
      console.error("leaderboard read failed", e)
      failed = true
    }
  }

  const sky =
    condition === Condition.Daily
      ? `Today's sky, ${day} UTC`
      : conditionName(condition)
  const flyHref = `/fly?a=${assist}&c=${condition}`

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-4xl px-5 pt-16 pb-24">
        <h1 className="display text-4xl leading-[1.02] font-extrabold tracking-[-0.02em] sm:text-6xl">
          Leaderboard
        </h1>
        <p className="mt-5 max-w-[62ch] text-lg text-muted-foreground">
          Only catches are posted, and every score here is the server&apos;s. It
          flies each run again from its seed and the pilot&apos;s inputs on the
          same physics, then ranks each pilot&apos;s best.
        </p>

        <nav aria-label="Level" className="mt-10">
          <ul className="flex flex-wrap gap-2">
            {ASSISTS.map((a) => (
              <li key={a.id}>
                <Link
                  href={href(a.id, condition)}
                  aria-current={a.id === assist ? "page" : undefined}
                  className="inline-flex h-11 items-center gap-2 rounded-sm bg-secondary px-4 text-body-sm font-medium shadow-border transition-colors duration-150 hover:bg-secondary-hover aria-[current=page]:bg-foreground aria-[current=page]:text-background aria-[current=page]:shadow-none"
                >
                  {a.name}
                  <span className="readout opacity-80">
                    ×{[1, 1.5, 2][a.id]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Sky" className="mt-3">
          <ul className="flex flex-wrap gap-x-1 gap-y-1">
            {SKIES.map((c) => (
              <li key={c}>
                <Link
                  href={href(assist, c)}
                  aria-current={c === condition ? "page" : undefined}
                  className="inline-flex h-10 items-center rounded-sm px-3 text-body-sm text-muted-foreground underline-offset-[6px] transition-colors duration-150 hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:underline"
                >
                  {conditionName(c)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-labelledby="board-title" className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="board-title" className="text-2xl font-bold">
              {ASSISTS[assist].name}, {sky}
            </h2>
            <ButtonLink href={flyHref}>Fly this board</ButtonLink>
          </div>

          {ref ? (
            <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-card px-4 py-3 text-body-sm shadow-border">
              <EngineMark size={28} label="" />
              <span>
                The autopilot, left to itself on seed {ref.seed}, scores{" "}
                <span className="readout font-semibold text-strong">
                  {nf.format(ref.score)}
                </span>
                .
              </span>
              <Link
                href={`/replay#${ref.replay}`}
                className="text-primary underline"
              >
                Watch it
              </Link>
            </p>
          ) : (
            <p className="mt-4 text-body-sm text-muted-foreground">
              {assist > 0
                ? "The autopilot only flies Level 0, so there's no reference run at this level."
                : "Today's seed is new, so there's no reference run for it yet."}
            </p>
          )}

          {!hasDatabase ? (
            <div className="mt-8 rounded-2xl bg-card p-6 shadow-border">
              <h3 className="text-lg font-semibold">
                The board isn&apos;t connected yet
              </h3>
              <p className="mt-2 max-w-[60ch] text-muted-foreground">
                Flights and replay links work, and the server still re-flies
                anything posted and reports its score. It just has nowhere to
                keep runs until a database is attached.
              </p>
            </div>
          ) : failed ? (
            <div
              role="alert"
              className="mt-8 rounded-2xl bg-card p-6 shadow-border"
            >
              <h3 className="text-lg font-semibold">
                The board couldn&apos;t be read
              </h3>
              <p className="mt-2 text-muted-foreground">
                Reload in a moment. Replay links don&apos;t depend on it.
              </p>
            </div>
          ) : runs && runs.length === 0 ? (
            <div className="mt-8 rounded-2xl bg-card p-6 shadow-border">
              <h3 className="text-lg font-semibold">
                No one&apos;s on this board yet
              </h3>
              <p className="mt-2 text-muted-foreground">
                Catch it and post the run, and you&apos;re first.
              </p>
            </div>
          ) : runs ? (
            <div
              role="region"
              aria-labelledby="board-title"
              tabIndex={0}
              className="relative mt-8 overflow-x-auto rounded-2xl bg-card shadow-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <table className="w-full text-body-sm">
                <thead>
                  <tr className="border-b border-border bg-raised text-muted-foreground">
                    <th
                      scope="col"
                      className="w-12 px-3 py-2.5 text-end font-medium sm:w-16 sm:px-4"
                    >
                      Rank
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-start font-medium sm:px-4"
                    >
                      Pilot
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-end font-medium sm:px-4"
                    >
                      Score
                    </th>
                    <th
                      scope="col"
                      className="hidden px-3 py-2.5 text-start font-medium sm:table-cell sm:px-4"
                    >
                      Flown
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-start font-medium sm:px-4"
                    >
                      <span className="sr-only">Replay</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r, i) => (
                    <tr
                      key={r.id}
                      className="border-b border-border last:border-0"
                    >
                      <td className="readout px-3 py-3 text-end text-muted-foreground sm:px-4">
                        {i + 1}
                      </td>
                      <th
                        scope="row"
                        className="px-3 py-3 text-start font-medium break-words text-foreground sm:px-4"
                      >
                        {r.name}
                      </th>
                      <td className="readout px-3 py-3 text-end font-semibold text-strong sm:px-4">
                        {nf.format(r.score)}
                      </td>
                      <td className="hidden px-3 py-3 text-muted-foreground sm:table-cell sm:px-4">
                        {when.format(new Date(r.createdAt))}
                      </td>
                      <td className="px-3 py-3 sm:px-4">
                        <Link
                          href={`/r/${r.id}`}
                          prefetch={false}
                          className="text-primary underline"
                        >
                          Watch
                          <span className="sr-only"> {r.name}&apos;s run</span>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </main>
      <SiteFooter />
    </>
  )
}
