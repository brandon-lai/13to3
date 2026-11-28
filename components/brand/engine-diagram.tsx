// The engine diagram: thirty-three nozzles in three rings. In flight it shows which engines
// are lit; on its own it is the wordmark, thirteen lit and then three.
import { cn } from "@/lib/utils"

import { G } from "@/lib/game/params"
import { EngineState, engineLayout } from "@/lib/sim/layout"

// Rounded so the server and the browser print identical coordinates.
const round = (v: number) => Math.round(v * 1000) / 1000
/** Nozzle centres in metres, seen from below: centre three, inner ten, outer twenty. */
export const NOZZLES = engineLayout({
  center: G.ringCenter,
  inner: G.ringInner,
  outer: G.ringOuter,
}).map((m) => ({ x: round(m.x), y: round(m.y) }))
const layout = NOZZLES
const R = 0.6
const VIEW = G.ringOuter + R + 0.35

export type EngineView = { state: EngineState; level: number }

/** An empty `label` marks the diagram as decorative. */
export function EngineDiagram({
  engines,
  className,
  label,
  size = 64,
}: {
  engines: EngineView[]
  className?: string
  label?: string
  size?: number
}) {
  const lit = engines.filter(
    (e) => e.state === EngineState.Running || e.state === EngineState.Starting
  ).length
  const failed = engines.filter((e) => e.state === EngineState.Failed).length
  const name =
    label ?? `${lit} of 33 engines lit${failed ? `, ${failed} failed` : ""}`
  return (
    <svg
      viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
      width={size}
      height={size}
      role={name ? "img" : undefined}
      aria-label={name || undefined}
      aria-hidden={name ? undefined : true}
      className={cn("shrink-0", className)}
    >
      <circle
        r={VIEW - 0.12}
        className="fill-none stroke-border"
        strokeWidth={0.12}
      />
      {layout.map((m, i) => {
        const e = engines[i] ?? { state: EngineState.Off, level: 0 }
        // The body frame has +y to the left looking up from below; mirror so the diagram
        // reads as seen from underneath, the way the webcast draws it.
        const cx = m.x
        const cy = -m.y
        if (e.state === EngineState.Failed) {
          return (
            <g key={i}>
              <circle
                cx={cx}
                cy={cy}
                r={R}
                className="fill-background stroke-no-go"
                strokeWidth={0.16}
              />
              <path
                d={`M${cx - R * 0.55} ${cy - R * 0.55}L${cx + R * 0.55} ${cy + R * 0.55}`}
                className="stroke-no-go"
                strokeWidth={0.16}
              />
            </g>
          )
        }
        const on =
          e.state === EngineState.Running || e.state === EngineState.Starting
        return (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={R}
            className={on ? "fill-lit" : "fill-unlit"}
            opacity={on ? 0.55 + 0.45 * Math.min(1, e.level / 0.8) : 1}
          />
        )
      })}
    </svg>
  )
}

/** The wordmark diagram: every centre and inner engine lit, or only the centre three. */
export function EngineMark({
  three = false,
  size = 40,
  className,
  label,
}: {
  three?: boolean
  size?: number
  className?: string
  label?: string
}) {
  const engines = layout.map((_, i) => ({
    state: i < 3 || (!three && i < 13) ? EngineState.Running : EngineState.Off,
    level: 1,
  }))
  return (
    <EngineDiagram
      engines={engines}
      size={size}
      className={className}
      label={label ?? (three ? "Three engines lit" : "Thirteen engines lit")}
    />
  )
}
