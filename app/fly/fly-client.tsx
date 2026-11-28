"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"

import { FlightApp } from "@/components/game/flight-app"
import { Setup } from "@/components/game/setup"
import { SiteHeader } from "@/components/site/chrome"
import {
  dailySeed,
  randomSeed,
  type Assist,
  type RunSpec,
} from "@/lib/game/run"
import { Condition } from "@/lib/sim/layout"

const STORE = "13to3.setup"

function specUrl(s: RunSpec) {
  const q = new URLSearchParams({ a: String(s.assist), c: String(s.condition) })
  if (s.condition !== Condition.Daily) q.set("s", String(s.seed))
  return `/fly?${q.toString()}`
}

export function FlyClient({
  assist,
  condition,
  seed,
}: {
  assist?: number
  condition?: number
  seed?: number
}) {
  const direct = assist !== undefined && condition !== undefined
  const [spec, setSpec] = useState<RunSpec | null>(() =>
    direct ? makeSpec(assist as Assist, condition as Condition, seed) : null
  )
  const stored = useSyncExternalStore(subscribeStorage, readStore, () => null)
  const remembered = useMemo(() => parseStore(stored), [stored])

  useEffect(() => {
    if (!spec) return
    const url = specUrl(spec)
    if (window.location.pathname + window.location.search !== url)
      window.history.replaceState(null, "", url)
    try {
      window.localStorage.setItem(
        STORE,
        JSON.stringify({ a: spec.assist, c: spec.condition })
      )
    } catch {}
  }, [spec])

  const onRestart = useCallback((same: boolean) => {
    if (same) return
    setSpec((s) =>
      s
        ? makeSpec(
            s.assist,
            s.condition === Condition.Daily ? Condition.Typical : s.condition
          )
        : s
    )
  }, [])

  if (!spec) {
    return (
      <>
        <SiteHeader />
        <main id="main" className="min-h-dvh">
          {/* Keyed so the remembered choice, read after hydration, reaches its initial state. */}
          <Setup
            key={stored ?? "default"}
            initialAssist={remembered.a}
            initialCondition={remembered.c}
            onFly={(a, c) => setSpec(makeSpec(a, c))}
          />
        </main>
      </>
    )
  }
  return (
    <main id="main" className="h-dvh w-full">
      <h1 className="sr-only">Flying the booster return</h1>
      <FlightApp
        key={`${spec.seed}-${spec.condition}-${spec.assist}`}
        mode="fly"
        spec={spec}
        onRestart={onRestart}
      />
    </main>
  )
}

function subscribeStorage(cb: () => void) {
  window.addEventListener("storage", cb)
  return () => window.removeEventListener("storage", cb)
}

function readStore(): string | null {
  try {
    return window.localStorage.getItem(STORE)
  } catch {
    return null
  }
}

function parseStore(raw: string | null): { a: Assist; c: Condition } {
  try {
    const v = raw ? (JSON.parse(raw) as { a: Assist; c: Condition }) : null
    if (v && v.a >= 0 && v.a <= 2 && v.c >= 0 && v.c <= 3) return v
  } catch {}
  return { a: 0, c: Condition.Calm }
}

function makeSpec(
  assist: Assist,
  condition: Condition,
  seed?: number
): RunSpec {
  const fixed = condition === Condition.Calm || condition === Condition.Flight5
  const s =
    condition === Condition.Daily
      ? dailySeed()
      : seed !== undefined && Number.isFinite(seed)
        ? seed >>> 0
        : fixed
          ? 1
          : randomSeed()
  return { seed: s, condition, assist }
}
