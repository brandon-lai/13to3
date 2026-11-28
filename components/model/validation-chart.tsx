// Sim against webcast: speed and altitude over the return, Flight 5. The plot is an SVG that
// stretches to its box (non-scaling strokes); the axis labels are HTML, so they stay a readable
// size at every width instead of shrinking with a fixed viewBox.
import data from "@/data/validation.json"
import { cn } from "@/lib/utils"

type V = {
  webcast: {
    samples: [number, number, number][]
    events: { t: number; label: string }[]
  }
  sim: {
    samples: [number, number, number][]
    events: Record<string, number | undefined>
  }
  crossings: [number, number, number | null][]
}
const d = data as unknown as V

const T0 = 160
const T1 = 425
const V_MAX = 6000
const H_MAX = 100
// The plot's own units: x across 0 to 1000, y down 0 to 100.
const X = (t: number) => ((t - T0) / (T1 - T0)) * 1000
const pct = (t: number) => ((t - T0) / (T1 - T0)) * 100
const YV = (v: number) => 100 - (v / V_MAX) * 100
const YH = (h: number) => 100 - (h / H_MAX) * 100

function path(points: [number, number][], sy: (v: number) => number) {
  return points
    .map(
      ([t, v], i) => `${i ? "L" : "M"}${X(t).toFixed(1)} ${sy(v).toFixed(2)}`
    )
    .join("")
}

const TICKS = [180, 220, 260, 300, 340, 380, 420]

function Panel({
  label,
  yTicks,
  sy,
  height,
  children,
  events,
}: {
  label: string
  yTicks: { v: number; text: string }[]
  sy: (v: number) => number
  height: string
  children: React.ReactNode
  events: number[]
}) {
  return (
    <div>
      <p className="mb-1.5 ps-12 text-sm text-muted-foreground sm:ps-14">
        {label}
      </p>
      <div className="grid grid-cols-[3rem_minmax(0,1fr)] sm:grid-cols-[3.5rem_minmax(0,1fr)]">
        <div className="relative" aria-hidden="true">
          {yTicks.map((y) => (
            <span
              key={y.v}
              className="readout absolute end-2 -translate-y-1/2 text-unit text-muted-foreground"
              style={{ top: `${sy(y.v)}%` }}
            >
              {y.text}
            </span>
          ))}
        </div>
        <div className={cn("relative", height)}>
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <rect width={1000} height={100} className="fill-well" />
            {TICKS.map((t) => (
              <line
                key={t}
                x1={X(t)}
                x2={X(t)}
                y1={0}
                y2={100}
                className="stroke-border"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {yTicks.map((y) => (
              <line
                key={y.v}
                x1={0}
                x2={1000}
                y1={sy(y.v)}
                y2={sy(y.v)}
                className="stroke-border"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {events.map((t) => (
              <line
                key={t}
                x1={X(t)}
                x2={X(t)}
                y1={0}
                y2={100}
                className="stroke-muted-foreground"
                strokeWidth={1}
                strokeDasharray="3 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {children}
          </svg>
        </div>
      </div>
    </div>
  )
}

export function ValidationChart({ compact = false }: { compact?: boolean }) {
  const web = d.webcast.samples.filter((s) => s[0] >= T0 && s[0] <= T1)
  const sim = d.sim.samples.filter((s) => s[0] >= T0 && s[0] <= T1)
  // The readout truncates: a reading of 45 km means somewhere in [45, 46).
  const band = web.filter((s) => s[2] >= 0)
  const upper = band.map(
    ([t, , km]) => [t, Math.min(H_MAX, km + 1)] as [number, number]
  )
  const lower = band.map(([t, , km]) => [t, km] as [number, number]).reverse()
  const bandPath =
    path(upper, YH) +
    lower.map(([t, v]) => `L${X(t).toFixed(1)} ${YH(v).toFixed(2)}`).join("") +
    "Z"
  const events = compact
    ? []
    : d.webcast.events.filter((e) => e.t >= T0).map((e) => e.t)
  const height = compact ? "h-40 sm:h-48" : "h-48 sm:h-60"
  const line = {
    fill: "none",
    vectorEffect: "non-scaling-stroke",
    strokeLinejoin: "round",
  } as const
  const id = compact ? "vc-compact" : "vc-full"
  return (
    <figure className="flex flex-col gap-4">
      <div
        role="img"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        className="flex flex-col gap-5"
      >
        <Panel
          label="Speed, km/h"
          yTicks={[0, 2000, 4000, 6000].map((v) => ({
            v,
            text: v.toLocaleString("en-US"),
          }))}
          sy={YV}
          height={height}
          events={events}
        >
          <path
            d={path(
              web.map((s) => [s[0], s[1]]),
              YV
            )}
            className="stroke-chart-2"
            strokeWidth={2}
            {...line}
          />
          <path
            d={path(
              sim.map((s) => [s[0], s[1]]),
              YV
            )}
            className="stroke-chart-1"
            strokeWidth={2.5}
            {...line}
          />
        </Panel>
        <div>
          <Panel
            label="Altitude, km"
            yTicks={[0, 25, 50, 75, 100].map((v) => ({ v, text: String(v) }))}
            sy={YH}
            height={height}
            events={events}
          >
            <path d={bandPath} className="fill-chart-2" opacity={0.28} />
            <path
              d={path(
                sim.map((s) => [s[0], s[2]]),
                YH
              )}
              className="stroke-chart-1"
              strokeWidth={2.5}
              {...line}
            />
          </Panel>
          <div
            className="grid grid-cols-[3rem_minmax(0,1fr)] sm:grid-cols-[3.5rem_minmax(0,1fr)]"
            aria-hidden="true"
          >
            <div />
            <div className="relative mt-1.5 h-5">
              {TICKS.map((t, i) => (
                <span
                  key={t}
                  className={cn(
                    "readout absolute -translate-x-1/2 text-unit whitespace-nowrap text-muted-foreground",
                    // Every other time label on phones, so they never run together.
                    i % 2 === 1 && "max-sm:hidden"
                  )}
                  style={{ left: `${pct(t)}%` }}
                >
                  T+{t}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p id={`${id}-title`} hidden>
        Speed and altitude, this sim against the Flight 5 webcast
      </p>
      <p id={`${id}-desc`} hidden>
        {`From stage separation to the catch the sim's autopilot run tracks the webcast readouts. On the way down it crosses each kilometre from 30 km to 1 km within ${validationFacts.maxGap.toFixed(1)} seconds of the real booster.`}
      </p>
      <figcaption className="flex flex-wrap gap-x-6 gap-y-2 text-body-sm text-muted-foreground">
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-0.5 w-6 shrink-0 bg-chart-2"
            aria-hidden="true"
          />
          Webcast readout, Flight 5; altitude as the band its truncated readout
          allows
        </span>
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-1 w-6 shrink-0 bg-chart-1"
            aria-hidden="true"
          />
          This sim, flown by its autopilot on Flight 5&apos;s morning winds
        </span>
        {!compact && (
          <span className="flex items-center gap-2">
            <span
              className="inline-block w-6 shrink-0 border-t border-dashed border-muted-foreground"
              aria-hidden="true"
            />
            Webcast events: separation, the boostback, the landing burn, the
            switch to three, the catch
          </span>
        )}
      </figcaption>
    </figure>
  )
}

const gaps = d.crossings
  .filter((c) => c[2] !== null)
  .map((c) => Math.abs((c[2] as number) - c[1]))

export const validationFacts = {
  boostbackStart: d.sim.events.boostbackStart ?? 0,
  boostbackEnd: d.sim.events.boostbackEnd ?? 0,
  landingBurn: d.sim.events.landingBurn ?? 0,
  threeEngines: d.sim.events.threeEngines ?? 0,
  shutdown: d.sim.events.shutdown ?? 0,
  crossings: d.crossings,
  maxGap: Math.max(...gaps),
  webcastEvents: d.webcast.events,
}
