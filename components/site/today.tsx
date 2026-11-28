"use client"

import { useSyncExternalStore } from "react"

import { dailySeed, utcDay } from "@/lib/game/run"

const noop = () => () => {}

/** Today's challenge line, computed in the browser so it turns over at midnight UTC. */
export function TodaySky() {
  const day = useSyncExternalStore(
    noop,
    () => utcDay(),
    () => null
  )
  if (!day)
    return (
      <>
        One seed for everyone on Earth each UTC day: the same winds, the same
        engines, one board.
      </>
    )
  return (
    <>
      One seed for everyone on {day} UTC: the same winds, the same engines, one
      board. Seed {dailySeed(day)}.
    </>
  )
}
