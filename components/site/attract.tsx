"use client"

import { Pause, Play } from "lucide-react"
import Image from "next/image"
import { useState, useSyncExternalStore, type ReactNode } from "react"

import { FlightApp } from "@/components/game/flight-app"
import { Button } from "@/components/ui/button"
import { Condition } from "@/lib/sim/layout"
import poster from "@/public/poster.jpg"

const SPEC = { seed: 1, condition: Condition.Flight5, assist: 0 as const }

/**
 * The landing page's live scene: the autopilot's last twenty seconds into the arms, looping, over a
 * still of its first frame. With reduced motion the still stays until someone presses play.
 */
export function AttractScene({ children }: { children: ReactNode }) {
  const reduced = useSyncExternalStore(
    subscribeMotion,
    reducedMotion,
    () => null
  )
  const posterMode = useSyncExternalStore(noop, isPosterMode, () => false)
  const [started, setStarted] = useState(false)
  const [paused, setPaused] = useState(false)
  // Unknown on the server; afterwards, live unless reduced motion holds it until a press.
  const live = reduced === null ? null : !reduced || started
  const playing = !!live && !paused
  return (
    <>
      <div className="absolute inset-0 [--focus-x:0.7]">
        <Image
          src={poster}
          alt=""
          fill
          sizes="100vw"
          loading="eager"
          fetchPriority="high"
          placeholder="blur"
          className="object-cover object-[70%_50%]"
        />
        {live && (
          <FlightApp
            mode="attract"
            spec={SPEC}
            startAt={START_AT}
            paused={paused || posterMode}
          />
        )}
      </div>
      {/*
        The card is centred in the space between the header and the strip. Below desktop the
        scene's control takes its own row under the card, so the two can never overlap; on
        desktop, where the card sits at the left, it moves to the scene's lower right.
      */}
      <div className="pointer-events-none z-10 mx-auto grid w-full max-w-6xl flex-1 grid-rows-[1fr_auto_1fr] px-5 pt-20 pb-24">
        <div className="row-start-2">{children}</div>
        {live !== null && (
          <div className="pointer-events-auto row-start-3 mt-4 self-start justify-self-end lg:absolute lg:end-6 lg:bottom-24 lg:mt-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => (live ? setPaused((p) => !p) : setStarted(true))}
            >
              {playing ? (
                <Pause absoluteStrokeWidth strokeWidth={1.75} />
              ) : (
                <Play absoluteStrokeWidth strokeWidth={1.75} />
              )}
              {playing ? "Pause the flight" : "Play the flight"}
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

const noop = () => () => {}
/** Development only: /?poster holds the loop on its first frame, to re-shoot public/poster.jpg. */
const isPosterMode = () =>
  process.env.NODE_ENV !== "production" &&
  new URLSearchParams(window.location.search).has("poster")
const MOTION = "(prefers-reduced-motion: reduce)"
const reducedMotion = () => window.matchMedia(MOTION).matches
function subscribeMotion(cb: () => void) {
  const m = window.matchMedia(MOTION)
  m.addEventListener("change", cb)
  return () => m.removeEventListener("change", cb)
}

/**
 * Seconds after liftoff the loop starts at: thirteen engines lit 700 m over the tower, two
 * seconds before the switch to three. `public/poster.jpg` is this frame from the hero camera.
 */
export const START_AT = 394
