"use client"
// The signature moment: thirteen lit, then ten go dark and three stay lit.

import { RotateCcw } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { NOZZLES } from "@/components/brand/engine-diagram"
import { Button } from "@/components/ui/button"
import { G } from "@/lib/game/params"

const layout = NOZZLES
const VIEW = G.ringOuter + 0.95

export function SwitchDemo() {
  const ref = useRef<HTMLDivElement>(null)
  const [three, setThree] = useState(false)
  const [played, setPlayed] = useState(false)

  const play = () => {
    setThree(false)
    window.setTimeout(() => setThree(true), 1300)
  }

  useEffect(() => {
    const el = ref.current
    if (!el || played) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPlayed(true)
          play()
          io.disconnect()
        }
      },
      { threshold: 0.6 }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [played])

  return (
    <div
      ref={ref}
      className="flex flex-col items-center gap-5 rounded-2xl bg-card p-8 shadow-border"
    >
      <svg
        viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
        className="w-full max-w-[300px]"
        role="img"
        aria-label={
          three
            ? "Three centre engines lit, ten shut down"
            : "Thirteen engines lit for the landing burn"
        }
      >
        <circle
          r={VIEW - 0.12}
          className="fill-none stroke-border"
          strokeWidth={0.1}
        />
        {layout.map((m, i) => {
          const lit = i < 3 || (i < 13 && !three)
          return (
            <circle
              key={i}
              cx={m.x}
              cy={-m.y}
              r={0.6}
              className={`${lit ? "fill-lit" : "fill-unlit"} transition-[fill] duration-300 ease-out`}
              style={{
                transitionDelay: lit || i < 3 ? "0ms" : `${(i - 3) * 30}ms`,
              }}
            />
          )
        })}
      </svg>
      <div className="text-center" aria-live="polite">
        <p className="readout text-4xl font-semibold text-strong">
          {three ? "3" : "13"}
        </p>
        <p className="text-body-sm text-muted-foreground">
          {three
            ? "Ten shut down. Three to the arms."
            : "Thirteen engines on the landing burn"}
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={play}>
        <RotateCcw absoluteStrokeWidth strokeWidth={1.75} />
        Play the switch again
      </Button>
    </div>
  )
}
