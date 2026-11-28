"use client"

import { useEffect, useState } from "react"

import { FlightApp } from "@/components/game/flight-app"
import { SiteFooter, SiteHeader } from "@/components/site/chrome"
import { ButtonLink } from "@/components/ui/button"
import { conditionName, decodeReplay, type RunSpec } from "@/lib/game/run"

type State =
  | { kind: "reading" }
  | { kind: "bad" }
  | { kind: "ok"; spec: RunSpec; log: Uint8Array }

export function ReplayClient() {
  const [state, setState] = useState<State>({ kind: "reading" })

  // The run lives in the fragment, so it never reaches a server log.
  useEffect(() => {
    const read = () => {
      const r =
        window.location.hash.length > 1
          ? decodeReplay(window.location.hash)
          : null
      setState(
        r && r.log.length > 0
          ? { kind: "ok", spec: r.spec, log: r.log }
          : { kind: "bad" }
      )
    }
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])

  if (state.kind === "bad") {
    return (
      <>
        <SiteHeader />
        <main
          id="main"
          className="mx-auto flex min-h-[60dvh] max-w-2xl flex-col justify-center px-5 py-20"
        >
          <h1 className="heading-wide text-4xl font-extrabold">
            This replay link is incomplete
          </h1>
          <p className="mt-4 text-lg text-muted-foreground">
            A replay link carries the whole flight after the{" "}
            <span className="readout">#</span>. Some apps cut long links short;
            copy it again from the end-of-flight card, or ask whoever sent it
            for the full link.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink size="lg" href="/fly?a=0&c=0">
              Fly the return yourself
            </ButtonLink>
            <ButtonLink size="lg" variant="secondary" href="/leaderboard">
              Watch runs from the leaderboard
            </ButtonLink>
          </div>
        </main>
        <SiteFooter />
      </>
    )
  }

  return (
    <main id="main" className="h-dvh w-full">
      <h1 className="sr-only">
        {state.kind === "ok"
          ? `Replay: ${conditionName(state.spec.condition)}, level ${state.spec.assist}`
          : "Replay"}
      </h1>
      {state.kind === "ok" && (
        <FlightApp
          key={window.location.hash}
          mode="replay"
          spec={state.spec}
          replayLog={state.log}
        />
      )}
    </main>
  )
}
